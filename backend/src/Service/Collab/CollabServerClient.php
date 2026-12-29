<?php

namespace App\Service\Collab;

use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Contracts\HttpClient\Exception\ExceptionInterface;
use Symfony\Contracts\HttpClient\HttpClientInterface;

/**
 * Asks the collab server to change a live document, for the few things Symfony itself starts:
 * rolling back to a revision, dropping connections after a lock, adding questions someone typed
 * outside the editor, and telling everyone who has a document open that something around it changed. It also builds the new document when a
 * reconstruction starts as a copy, since only it can edit Yjs state.
 *
 * Changes to a live document must go through the collab server so every connected browser gets
 * them as a normal edit (see collab/README.md). Requests are signed the same way as the ones the
 * collab server sends here (CollabRequestSignature), and it checks them the same way
 * (collab/src/internal.ts).
 */
class CollabServerClient
{
    public function __construct(
        private readonly HttpClientInterface $httpClient,
        private readonly CollabRequestSignature $signature,
        #[Autowire(env: 'COLLAB_INTERNAL_URL')]
        private readonly string $baseUrl,
    ) {}

    /**
     * Replaces the content of a live document with an earlier state (a Yjs update, e.g. from a
     * CollabDocumentRevision). Everyone who has it open sees the change at once, and the result is
     * stored like any other edit.
     *
     * @throws CollabServerException
     */
    public function restore(string $documentName, string $state): void
    {
        $this->post(
            sprintf('/internal/documents/%s/restore', rawurlencode($documentName)),
            (string) json_encode(['state' => base64_encode($state)])
        );
    }

    /**
     * Closes every connection to a document. Browsers reconnect straight away with a new token,
     * so a lock or reopen takes effect for people who already had the document open.
     *
     * @throws CollabServerException
     */
    public function disconnect(string $documentName): void
    {
        $this->post(sprintf('/internal/documents/%s/disconnect', rawurlencode($documentName)), '');
    }

    /**
     * Sends a small JSON message to everyone who has the document open, as a Hocuspocus stateless
     * message. Nothing happens when nobody has it open. A short timeout: this is a notification,
     * sent while someone waits for their own request.
     *
     * @param array<string, scalar> $message
     *
     * @throws CollabServerException
     */
    public function broadcast(string $documentName, array $message): void
    {
        $this->post(
            sprintf('/internal/documents/%s/broadcast', rawurlencode($documentName)),
            (string) json_encode($message),
            3
        );
    }

    /**
     * Builds a new document from `$state` for a reconstruction that starts as a copy of another
     * one: the same questions, without that exam's days (collab/src/server.ts, freshCopy). The
     * collab server keeps nothing of it; the caller stores what comes back.
     *
     * @return array{state: string, content: array<string, mixed>|null, fields: array<string, mixed>}
     *
     * @throws CollabServerException
     */
    public function copy(string $documentName, string $state): array
    {
        $answer = json_decode(
            $this->post(
                sprintf('/internal/documents/%s/copy', rawurlencode($documentName)),
                (string) json_encode(['state' => base64_encode($state)]),
                5
            ),
            true
        );

        $copied = is_array($answer) && is_string($answer['state'] ?? null)
            ? base64_decode($answer['state'], true)
            : false;
        if (false === $copied) {
            throw new CollabServerException('The collab server did not answer with a document.');
        }

        return [
            'state' => $copied,
            'content' => is_array($answer['content'] ?? null) ? $answer['content'] : null,
            'fields' => is_array($answer['fields'] ?? null) ? $answer['fields'] : [],
        ];
    }

    /**
     * Adds blocks at the end of a live document as one edit by this user, whether or not anyone has
     * it open, and returns the ids it really added: a block whose `attrs.id` is already in the
     * document is skipped, so asking again is safe. It answers once the result is stored here, so
     * never call this inside a transaction that touches the document. A document that takes no more
     * edits is an exception with code 409.
     *
     * @param non-empty-list<array<string, mixed>>                          $nodes TipTap JSON, each with `attrs.id`
     * @param array{id: string, label: string, aliases: list<string>}|null $day
     *
     * @return list<string>
     *
     * @throws CollabServerException
     */
    public function append(string $documentName, int $userId, array $nodes, ?array $day): array
    {
        $body = json_encode(
            ['nodes' => $nodes, 'day' => $day, 'userId' => (string) $userId],
            JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
        );
        $answer = json_decode($this->post(sprintf('/internal/documents/%s/append', rawurlencode($documentName)), $body), true);
        if (!is_array($answer) || !is_array($answer['added'] ?? null)) {
            throw new CollabServerException('The collab server did not say what it added.');
        }

        return array_values(array_filter($answer['added'], 'is_string'));
    }

    /**
     * Returns the body of the answer.
     *
     * @throws CollabServerException
     */
    private function post(string $path, string $body, int $timeout = 10): string
    {
        $timestamp = time();
        $headers = [
            'Content-Type' => 'application/json',
            CollabRequestSignature::HEADER_TIMESTAMP => (string) $timestamp,
            CollabRequestSignature::HEADER_SIGNATURE => $this->signature->sign('POST', $path, $timestamp, $body),
        ];
        $url = rtrim($this->baseUrl, '/') . $path;
        $options = ['headers' => $headers, 'body' => $body, 'timeout' => $timeout];

        try {
            $response = $this->httpClient->request('POST', $url, $options);
            $status = $response->getStatusCode();
            $content = $response->getContent(false);
        } catch (ExceptionInterface $exception) {
            throw new CollabServerException('The collab server could not be reached.', 0, $exception);
        }

        if ($status < 200 || $status >= 300) {
            throw new CollabServerException(sprintf('The collab server answered HTTP %d.', $status), $status);
        }

        return $content;
    }
}
