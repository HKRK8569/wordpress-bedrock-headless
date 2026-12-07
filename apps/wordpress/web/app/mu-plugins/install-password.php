<?php

/**
 * Plugin Name: Initial Administrator Password
 */

if (!wp_installing() || realpath($_SERVER['SCRIPT_FILENAME'] ?? '') !== realpath(ABSPATH . 'wp-admin/install.php')) {
    return;
}

add_action('wp_loaded', static function (): void {
    if (is_blog_installed()) {
        return;
    }

    $requirement = '初期管理者のパスワードは15文字以上で、英字・数字・記号をそれぞれ1文字以上含めてください。';
    $hasRequiredCharacters = static fn (string $password): bool => preg_match('/[A-Za-z]/', $password) === 1
        && preg_match('/[0-9]/', $password) === 1
        && preg_match('/[\p{P}\p{S}]/u', $password) === 1;

    add_filter('gettext_default', static function (string $translation, string $text) use ($requirement): string {
        if ($text === 'You will need this password to log&nbsp;in. Please store it in a secure location.') {
            return $translation . ' ' . esc_html($requirement);
        }

        return $translation;
    }, 10, 2);

    add_filter('random_password', static function (string $password, int $length, bool $special) use ($hasRequiredCharacters): string {
        // An empty installer field makes WordPress generate a 12-character password without symbols.
        if ($length === 12 && !$special) {
            return wp_generate_password(18);
        }

        return $length === 18 && $special && !$hasRequiredCharacters($password) ? $password . 'A1!' : $password;
    }, 10, 3);

    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || (int) ($_GET['step'] ?? 0) !== 2) {
        return;
    }

    $input = $_POST['admin_password'] ?? '';
    if (is_string($input)) {
        $password = trim(wp_unslash($input));
        if ($password === '' || (strlen($password) <= 4096 && mb_strlen($password, 'UTF-8') >= 15 && $hasRequiredCharacters($password))) {
            return;
        }
    }

    nocache_headers();
    wp_die(esc_html($requirement), '初期管理者のパスワード', ['response' => 400, 'back_link' => true]);
});
