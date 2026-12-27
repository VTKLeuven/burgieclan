<?php

namespace App\Service\DocumentAnalysis;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Runtime configuration for Kenny (VTK's local GPU/AI server).
 *
 * Uses the same OpenAI-compatible conventions as the VTK website (`AI_API_URL`, `AI_API_KEY`,
 * `AI_MODEL`):
 *  - Open WebUI on Kenny: `https://llm.vtk.be/api` with Bearer API key (`sk-...`)
 *  - vLLM directly over Tailscale: `http://kenny:8000/v1` (API key optional)
 *  - Default model `kenny-active` routes to whichever model is currently loaded on Kenny.
 *
 * Empty `AI_API_URL` leaves automatic screening disabled without error.
 */
final class KennyConfig
{
    public const DEFAULT_MODEL = 'kenny-active';
    public const DEFAULT_MAX_VISION_PAGES = 40;
    public const DEFAULT_CHUNK_MAX_CHARS = 16000;

    public readonly string $apiUrl;
    public readonly string $apiKey;
    public readonly string $model;
    public readonly string $visionModel;
    public readonly string $embeddingApiUrl;
    public readonly string $embeddingModel;
    public readonly int $maxVisionPages;
    public readonly int $chunkMaxChars;

    public function __construct(
        #[Autowire(env: 'AI_API_URL')]
        string $apiUrl = '',
        #[Autowire(env: 'AI_API_KEY')]
        string $apiKey = '',
        #[Autowire(env: 'AI_MODEL')]
        string $model = self::DEFAULT_MODEL,
        #[Autowire(env: 'AI_VISION_MODEL')]
        string $visionModel = '',
        #[Autowire(env: 'AI_EMBEDDING_API_URL')]
        string $embeddingApiUrl = '',
        #[Autowire(env: 'AI_EMBEDDING_MODEL')]
        string $embeddingModel = '',
        #[Autowire(env: 'int:AI_MAX_VISION_PAGES')]
        int $maxVisionPages = self::DEFAULT_MAX_VISION_PAGES,
        #[Autowire(env: 'int:AI_CHUNK_MAX_CHARS')]
        int $chunkMaxChars = self::DEFAULT_CHUNK_MAX_CHARS,
    ) {
        $this->apiUrl = rtrim(trim($apiUrl), '/');
        $this->apiKey = trim($apiKey);
        $resolvedModel = trim($model);
        $this->model = '' !== $resolvedModel ? $resolvedModel : self::DEFAULT_MODEL;
        $resolvedVision = trim($visionModel);
        $this->visionModel = '' !== $resolvedVision ? $resolvedVision : $this->model;
        $resolvedEmbeddingUrl = rtrim(trim($embeddingApiUrl), '/');
        $this->embeddingApiUrl = '' !== $resolvedEmbeddingUrl ? $resolvedEmbeddingUrl : $this->apiUrl;
        $this->embeddingModel = trim($embeddingModel);
        $this->maxVisionPages = max(0, $maxVisionPages);
        $this->chunkMaxChars = max(4000, $chunkMaxChars);
    }

    public function isConfigured(): bool
    {
        return '' !== $this->apiUrl;
    }

    public function isEmbeddingConfigured(): bool
    {
        return '' !== $this->embeddingApiUrl && '' !== $this->embeddingModel;
    }

    public function chatCompletionsUrl(): string
    {
        return $this->apiUrl . '/chat/completions';
    }

    public function embeddingsUrl(): string
    {
        return $this->embeddingApiUrl . '/embeddings';
    }
}
