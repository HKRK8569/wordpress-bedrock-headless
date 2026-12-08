<?php

use Aws\CodePipeline\CodePipelineClient;
use Aws\Credentials\CredentialProvider;

final class HeadlessSiteRebuild
{
    private const PENDING = 'headless_site_rebuild_pending';

    public function __construct(
        private readonly string $pipelineName,
        private readonly string $region,
        private readonly ?CodePipelineClient $client = null,
    ) {}

    public function enqueue(): void
    {
        global $wpdb;

        $token = wp_generate_uuid4();
        // Each build reads the entire site. Keep the latest request using an atomic upsert.
        if ($wpdb->query($wpdb->prepare(
            "INSERT INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, %s, 'off')
            ON DUPLICATE KEY UPDATE option_value = %s",
            self::PENDING,
            $token,
            $token,
        )) === false) {
            throw new RuntimeException('Could not save the site rebuild request.');
        }
    }

    public function pendingToken(): ?string
    {
        global $wpdb;

        $token = $wpdb->get_var($wpdb->prepare(
            "SELECT option_value FROM {$wpdb->options} WHERE option_name = %s",
            self::PENDING,
        ));
        if ($wpdb->last_error !== '') {
            throw new RuntimeException('Could not read the site rebuild request.');
        }

        return $token;
    }

    public function startPending(string $token): void
    {
        global $wpdb;

        if ($this->pendingToken() !== $token) {
            return;
        }

        $client = $this->client ?? new CodePipelineClient([
            'version' => '2015-07-09',
            'region' => $this->region,
            'credentials' => CredentialProvider::memoize(CredentialProvider::ecsCredentials()),
            'http' => ['connect_timeout' => 2, 'timeout' => 10],
        ]);
        $client->startPipelineExecution([
            'name' => $this->pipelineName,
            'clientRequestToken' => $token,
        ]);

        if ($wpdb->delete($wpdb->options, ['option_name' => self::PENDING, 'option_value' => $token]) === false) {
            throw new RuntimeException('Could not clear the site rebuild request.');
        }
    }
}
