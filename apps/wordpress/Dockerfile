# syntax=docker/dockerfile:1
FROM php:8.5-apache

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libfreetype-dev \
        libicu-dev \
        libjpeg-dev \
        libpng-dev \
        libwebp-dev \
        libzip-dev \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j "$(nproc)" exif gd intl mysqli zip \
    && rm -rf /var/lib/apt/lists/*

COPY --from=composer/composer:2-bin /composer /usr/local/bin/composer

WORKDIR /var/www/html

COPY composer.json composer.lock ./
COPY config/ ./config/
COPY --exclude=wp --exclude=app/uploads web/ ./web/

RUN COMPOSER_ALLOW_SUPERUSER=1 composer install --no-dev --no-interaction --no-progress \
    && composer check-platform-reqs --no-dev \
    && install -d -o www-data -g www-data web/app/uploads

COPY scripts/ ./scripts/

COPY apache/000-default.conf /etc/apache2/sites-available/000-default.conf
RUN a2enmod rewrite && apache2ctl configtest
