#!/usr/bin/env bash
# Compila y (re)arranca la aplicación ya copiada en /var/www/diagramador.
# Requiere el .env de producción en su sitio. Uso: bash configurar.sh <dominio>
set -euo pipefail
DOMINIO="$1"
APP=/var/www/diagramador
cd "$APP"

mkdir -p storage/framework/{cache/data,sessions,views} storage/logs bootstrap/cache
composer install --no-dev --optimize-autoloader --no-interaction --quiet
npm ci --no-audit --no-fund --silent
npm run build
grep -q '^APP_KEY=base64' .env || php artisan key:generate --force

# PHP (web) y el usuario ubuntu (cola, Reverb, tareas) escriben en las mismas carpetas.
sudo chown -R ubuntu:www-data "$APP"
sudo chmod -R ug+rwX storage bootstrap/cache
sudo find storage bootstrap/cache -type d -exec chmod g+s {} +
sudo chmod 640 .env

# Laravel publica los cambios al Reverb de esta máquina, no por el dominio público.
grep -q '^REVERB_PUBLISH_HOST=' .env || printf '\nREVERB_PUBLISH_HOST=127.0.0.1\nREVERB_PUBLISH_PORT=8080\nREVERB_PUBLISH_SCHEME=http\n' >> .env

php artisan migrate --force
php artisan storage:link --force >/dev/null
php artisan config:cache && php artisan route:cache && php artisan view:cache

printf 'upload_max_filesize=25M\npost_max_size=25M\nmax_execution_time=300\n' | sudo tee /etc/php/8.3/fpm/conf.d/90-diagramador.ini >/dev/null
sudo sed -i 's/^pm.max_children = .*/pm.max_children = 24/' /etc/php/8.3/fpm/pool.d/www.conf

# Certbot agrega el bloque HTTPS a este archivo: no pisarlo si ya existe.
if ! sudo grep -q 'listen 443' /etc/nginx/sites-available/diagramador 2>/dev/null; then
    sed "s/__DOMINIO__/$DOMINIO/" despliegue/nginx.conf | sudo tee /etc/nginx/sites-available/diagramador >/dev/null
    sudo ln -sf /etc/nginx/sites-available/diagramador /etc/nginx/sites-enabled/diagramador
    sudo rm -f /etc/nginx/sites-enabled/default
fi

# Compresión y caché de los archivos compilados (su nombre cambia en cada compilación).
sudo tee /etc/nginx/conf.d/diagramador-rendimiento.conf >/dev/null <<'NGINX'
gzip_types text/css application/javascript application/json image/svg+xml;
gzip_min_length 1024;
gzip_vary on;
map $uri $diagramador_expira { default off; ~^/build/ 30d; }
expires $diagramador_expira;
NGINX
sudo sed -i 's/listen 443 ssl;/listen 443 ssl http2;/' /etc/nginx/sites-available/diagramador

servicio() {
    sudo tee "/etc/systemd/system/diagramador-$1.service" >/dev/null <<EOF
[Unit]
Description=Diagramador $1
After=network.target mongod.service

[Service]
User=ubuntu
Group=www-data
UMask=0002
WorkingDirectory=$APP
ExecStart=/usr/bin/php artisan $2
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
}
servicio reverb "reverb:start"
# Un solo trabajador: la fila de turnos de Nova en vivo lo supone (documentacion/12).
servicio cola "queue:work --tries=1 --timeout=240 --sleep=1"
servicio tareas "schedule:work"

sudo systemctl daemon-reload
sudo systemctl enable --quiet diagramador-{reverb,cola,tareas}
sudo systemctl restart diagramador-{reverb,cola,tareas} php8.3-fpm
sudo nginx -t && sudo systemctl reload nginx
echo CONFIGURADO
