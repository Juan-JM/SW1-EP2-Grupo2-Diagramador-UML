#!/usr/bin/env bash
# Prepara un Ubuntu 24.04 limpio. Uso: sudo bash instalar.sh
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update -q
apt-get install -yq nginx certbot python3-certbot-nginx docker.io unzip gnupg curl composer nodejs npm \
    php8.3-fpm php8.3-cli php8.3-mbstring php8.3-xml php8.3-curl php8.3-zip php8.3-bcmath php8.3-intl \
    php8.3-dev php-pear libssl-dev pkg-config

# Extensión de MongoDB (la del repositorio de Ubuntu es demasiado antigua).
if ! php -m | grep -q '^mongodb$'; then
    printf '\n\n\n\n\n\n\n\n\n\n' | pecl install mongodb >/tmp/pecl.log
    echo 'extension=mongodb.so' > /etc/php/8.3/mods-available/mongodb.ini
    phpenmod mongodb
fi

# MongoDB 8 desde el repositorio oficial.
curl -fsSL https://www.mongodb.org/static/pgp/server-8.0.asc | gpg --dearmor --yes -o /usr/share/keyrings/mongodb-8.gpg
echo 'deb [arch=amd64 signed-by=/usr/share/keyrings/mongodb-8.gpg] https://repo.mongodb.org/apt/ubuntu noble/mongodb-org/8.0 multiverse' \
    > /etc/apt/sources.list.d/mongodb-org-8.0.list
apt-get update -q
apt-get install -yq mongodb-org
systemctl enable --now mongod

# Qdrant (búsqueda semántica), solo accesible desde el propio servidor.
docker inspect qdrant >/dev/null 2>&1 || docker run -d --name qdrant --restart unless-stopped \
    -p 127.0.0.1:6333:6333 -v qdrant_data:/qdrant/storage qdrant/qdrant:v1.20.0

mkdir -p /var/www/diagramador
chown ubuntu:www-data /var/www/diagramador
echo INSTALADO
