FROM php:8.4.27-apache@sha256:884f64b47174de2c0e813270fe7b24a18605729fcebe201302d98c38805530d0

# Install system dependencies
RUN apt-get update && apt-get install -y \
    git \
    curl \
    poppler-utils \
    libpng-dev \
    libjpeg62-turbo-dev \
    libwebp-dev \
    libonig-dev \
    libxml2-dev \
    zip \
    unzip \
    libzip-dev \
    libicu-dev \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

# Install PHP extensions
RUN docker-php-ext-install \
    pdo_pgsql \
    pgsql \
    zip \
    intl \
    xml

# gd re-encodes images uploaded to exam reconstructions (resize, strip metadata); exif reads a
# photo's orientation first, so stripping the metadata does not leave it lying on its side.
RUN docker-php-ext-configure gd --with-jpeg --with-webp \
    && docker-php-ext-install gd exif

# Configure PHP
RUN echo "memory_limit=512M" > /usr/local/etc/php/conf.d/memory-limit.ini

# Get latest Composer
COPY --from=composer:latest@sha256:c7f68260503e3c1f0ece10bdbe84519fd98d48ba091f2c02f16ea94a7faae337 /usr/bin/composer /usr/bin/composer

WORKDIR /app/backend

# Copy composer files first
COPY backend/composer.json backend/composer.lock ./
COPY backend/phpstan.neon.dist ./phpstan.neon.dist

# Base directory setup
RUN mkdir -p var/cache var/log var/sessions && \
    chown -R www-data:www-data var && \
    chmod -R 775 var

# Install Symfony CLI
RUN curl -1sLf 'https://dl.cloudsmith.io/public/symfony/stable/setup.deb.sh' | bash && \
    apt-get update && apt-get install -y symfony-cli && \
    rm -rf /var/lib/apt/lists/*

# Install dependencies
RUN composer install --no-scripts

# The symfony CLI records the running server in a state file under $HOME, which lives in this
# container's writable layer and so survives a restart. Container PIDs restart from 1 on every
# boot, so a leftover file pointing at a low PID reliably matches some unrelated process on the
# next boot - often `server:start` itself - and the CLI then reports "the local web server is
# already running", prints its info block and exits 0, taking the container with it.
#
# `server:stop` cannot clear that: it runs early enough that the recorded PID is not yet in use,
# so it sees nothing to stop and leaves the file alone. Deleting the file is what makes a restart
# deterministic. Nothing can legitimately be running at this point - the shell is PID 1. Both
# state directories are covered because the CLI moved from ~/.symfony5 to ~/.config/symfony-cli.
CMD ["sh", "-c", "rm -f \"$HOME\"/.config/symfony-cli/var/*.pid \"$HOME\"/.symfony5/var/*.pid; symfony server:start --port=8000 --no-tls --allow-all-ip"]
