<?php

namespace App\Service\DocumentAnalysis;

use Symfony\Contracts\HttpClient\Exception\TransportExceptionInterface;
use Symfony\Contracts\HttpClient\HttpClientInterface;

/**
 * OpenAI-compatible HTTP client for Kenny (Open WebUI at https://llm.vtk.be/api or direct vLLM
 * at http://kenny:8000/v1).
 *
 * Mirrors the request/parsing conventions of vtk-website-new's AiTranslator:
 *  - `response_format: { type: "json_object" }`
 *  - `chat_template_kwargs: { enable_thinking: false }` to keep reasoning models (Qwen3/Gemma4)
 *    from spending hundreds of tokens on `<think>` blocks during structured screening
 *  - Defensive stripping of `<think>...</think>` tags, markdown code fences, and stray prose
 *    around the JSON payload.
 */
class KennyClient
{
    private const CHAT_TIMEOUT_SECONDS = 180;
    private const EMBEDDING_TIMEOUT_SECONDS = 60;

    public function __construct(
        private readonly HttpClientInterface $httpClient,
        private readonly KennyConfig $config,
    ) {
    }

    public function getConfig(): KennyConfig
    {
        return $this->config;
    }

    /**
     * Runs a structured JSON chat completion (text-only or multimodal vision).
     *
     * @param list<array<string, mixed>> $messages OpenAI chat messages
     *
     * @return array{data: array<string, mixed>, model: string}
     *
     * @throws KennyUnavailableException on network/timeout/429/5xx errors (retryable)
     * @throws KennyRequestException     on auth/4xx/invalid-JSON errors (non-retryable)
     */
    public function chatJson(array $messages, bool $vision = false, float $temperature = 0.1): array
    {
        if (!$this->config->isConfigured()) {
            throw new KennyRequestException('Kenny AI_API_URL is not configured.');
        }

        $requestedModel = $vision ? $this->config->visionModel : $this->config->model;
        $payload = [
            'model' => $requestedModel,
            'messages' => $messages,
            'temperature' => $temperature,
            'response_format' => ['type' => 'json_object'],
            'chat_template_kwargs' => ['enable_thinking' => false],
        ];

        $decoded = $this->postJson(
            $this->config->chatCompletionsUrl(),
            $payload,
            self::CHAT_TIMEOUT_SECONDS,
            $vision,
        );

        $choices = $decoded['choices'] ?? null;
        if (!is_array($choices) || !isset($choices[0]) || !is_array($choices[0])) {
            throw new KennyRequestException('Kenny response did not include any choices.', malformedAnswer: true);
        }

        $content = $choices[0]['message']['content'] ?? null;
        if (!is_string($content) || '' === trim($content)) {
            throw new KennyRequestException('Kenny returned an empty completion.', malformedAnswer: true);
        }

        $modelUsed = isset($decoded['model']) && is_string($decoded['model']) && '' !== trim($decoded['model'])
            ? trim($decoded['model'])
            : $requestedModel;

        return [
            'data' => self::extractJsonObject($content),
            'model' => $modelUsed,
        ];
    }

    /**
     * Generates a semantic embedding vector through Kenny's OpenAI-compatible `/embeddings` endpoint.
     *
     * @return array{vector: list<float>, model: string, dimensions: int}
     *
     * @throws KennyUnavailableException
     * @throws KennyRequestException
     */
    public function embed(string $input): array
    {
        if (!$this->config->isEmbeddingConfigured()) {
            throw new KennyRequestException('Kenny embedding endpoint or model is not configured.');
        }

        $decoded = $this->postJson(
            $this->config->embeddingsUrl(),
            [
                'model' => $this->config->embeddingModel,
                'input' => $input,
            ],
            self::EMBEDDING_TIMEOUT_SECONDS,
            false,
        );

        $raw = $decoded['data'][0]['embedding'] ?? null;
        if (!is_array($raw) || [] === $raw) {
            throw new KennyRequestException('Kenny embeddings response did not include a vector.');
        }

        $vector = [];
        foreach ($raw as $value) {
            if (!is_int($value) && !is_float($value)) {
                throw new KennyRequestException('Kenny embeddings vector contained a non-numeric value.');
            }
            $vector[] = (float) $value;
        }

        $modelUsed = isset($decoded['model']) && is_string($decoded['model']) && '' !== trim($decoded['model'])
            ? trim($decoded['model'])
            : $this->config->embeddingModel;

        return [
            'vector' => $vector,
            'model' => $modelUsed,
            'dimensions' => count($vector),
        ];
    }

    /**
     * Strips `<think>...</think>` blocks, markdown code fences, and stray leading/trailing prose
     * before decoding a JSON object returned by an LLM.
     *
     * @return array<string, mixed>
     *
     * @throws KennyRequestException
     */
    public static function extractJsonObject(string $rawContent): array
    {
        $cleaned = preg_replace('/<think>[\s\S]*?<\/think>/i', '', $rawContent) ?? $rawContent;
        $cleaned = trim($cleaned);
        $cleaned = preg_replace('/^```(?:json)?\s*/i', '', $cleaned) ?? $cleaned;
        $cleaned = preg_replace('/\s*```$/', '', $cleaned) ?? $cleaned;
        $cleaned = trim($cleaned);

        $decoded = json_decode($cleaned, true);
        if (!is_array($decoded) || array_is_list($decoded)) {
            $start = strpos($cleaned, '{');
            $end = strrpos($cleaned, '}');
            if (false === $start || false === $end || $end <= $start) {
                throw new KennyRequestException('Kenny response did not contain a valid JSON object.', malformedAnswer: true);
            }
            $decoded = json_decode(substr($cleaned, $start, $end - $start + 1), true);
            if (!is_array($decoded) || array_is_list($decoded)) {
                throw new KennyRequestException('Kenny response contained malformed JSON.', malformedAnswer: true);
            }
        }

        return $decoded;
    }

    /**
     * @param array<string, mixed> $payload
     *
     * @return array<string, mixed>
     */
    private function postJson(string $url, array $payload, int $timeoutSeconds, bool $vision): array
    {
        $headers = [
            'Content-Type' => 'application/json',
            'Accept' => 'application/json',
        ];
        if ('' !== $this->config->apiKey) {
            $headers['Authorization'] = 'Bearer ' . $this->config->apiKey;
        }

        try {
            $response = $this->httpClient->request(
                'POST',
                $url,
                [
                    'headers' => $headers,
                    'json' => $payload,
                    'timeout' => $timeoutSeconds,
                    'max_duration' => $timeoutSeconds,
                ]
            );
            $status = $response->getStatusCode();
            $body = $response->getContent(false);
        } catch (TransportExceptionInterface $e) {
            throw new KennyUnavailableException('Could not reach Kenny: ' . $e->getMessage(), 0, $e);
        } catch (\Throwable $e) {
            throw new KennyUnavailableException('Kenny request failed: ' . $e->getMessage(), 0, $e);
        }

        if (429 === $status || $status >= 500) {
            throw new KennyUnavailableException(
                sprintf('Kenny temporarily unavailable (HTTP %d): %s', $status, self::snippet($body))
            );
        }

        if (401 === $status || 403 === $status) {
            throw new KennyRequestException(
                sprintf('Kenny rejected credentials (HTTP %d). Check AI_API_KEY.', $status),
                $status,
            );
        }

        if ($status < 200 || $status >= 300) {
            $visionUnsupported = $vision && self::looksLikeVisionUnsupported($status, $body);
            throw new KennyRequestException(
                sprintf('Kenny returned HTTP %d: %s', $status, self::snippet($body)),
                $status,
                $visionUnsupported,
            );
        }

        $decoded = json_decode($body, true);
        if (!is_array($decoded)) {
            throw new KennyRequestException('Kenny returned a non-JSON response.', $status);
        }

        return $decoded;
    }

    private static function looksLikeVisionUnsupported(int $status, string $body): bool
    {
        if (!in_array($status, [400, 404, 415, 422], true)) {
            return false;
        }

        $lower = strtolower($body);
        foreach (['image_url', 'multimodal', 'vision', 'image input', 'does not support image', 'not a multimodal'] as $needle) {
            if (str_contains($lower, $needle)) {
                return true;
            }
        }

        return false;
    }

    private static function snippet(string $body): string
    {
        $clean = trim(preg_replace('/\s+/', ' ', $body) ?? $body);

        return mb_substr($clean, 0, 240);
    }
}
