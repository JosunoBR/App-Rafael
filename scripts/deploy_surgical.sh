#!/usr/bin/env bash
#
# Deploy cirurgico do Mega 12 (sem mexer em Nginx/UFW).
#
# Substitui o uso de scripts/deploy_vps_hostinger.sh no dia a dia: aquele
# script reinstala o Nginx a partir de um heredoc (sem SSL) e derrubaria o
# HTTPS e o cache de assets.
#
# Fluxo: git sync -> build -> distribui assets no diretorio acumulado ->
#        pre-comprime -> poda antigos -> restart do PM2 -> health check.
#
# Uso (no servidor, como root):
#   bash scripts/deploy_surgical.sh [branch]
#
set -euo pipefail

BRANCH="${1:-main}"
APP_DIR="/var/www/app-rafael"
SERVED_DIR="/var/www/mega12-served/assets"
RETENCAO_DIAS="${RETENCAO_DIAS:-21}"
PM2_APP="mega12-sistema"
PORTA="3001"

passo() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }
ok()    { printf '    \033[1;32m✓\033[0m %s\n' "$1"; }

if [ ! -d "$APP_DIR/.git" ]; then
  echo "ERRO: $APP_DIR nao parece ser um repositorio git." >&2
  exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "ERRO: execute como root." >&2
  exit 1
fi

REV_ANTES=$(git -C "$APP_DIR" rev-parse --short HEAD)

passo "1/7 Sincronizando codigo ($BRANCH)"
git -C "$APP_DIR" fetch origin "$BRANCH" --quiet
git -C "$APP_DIR" reset --hard "origin/$BRANCH"
ok "HEAD anterior: $REV_ANTES -> novo: $(git -C "$APP_DIR" rev-parse --short HEAD)"

# Arquivos ignorados (backend/.env, backend/data) nao sao tocados pelo reset.
if [ ! -f "$APP_DIR/backend/.env" ]; then
  echo "AVISO: backend/.env ausente — segredos precisam existir para a API subir." >&2
fi

passo "2/7 Dependencias do backend"
(cd "$APP_DIR/backend" && npm install --no-audit --no-fund --silent)
ok "backend ok"

passo "3/7 Build do frontend"
(cd "$APP_DIR/web" && npm install --no-audit --no-fund --silent && npm run build)
ok "build concluido"

passo "4/7 Distribuindo assets para o diretorio acumulado"
mkdir -p "$SERVED_DIR"
ANTES=$(find "$SERVED_DIR" -maxdepth 1 -type f | wc -l)
cp -a "$APP_DIR/web/dist/assets/." "$SERVED_DIR/"
DEPOIS=$(find "$SERVED_DIR" -maxdepth 1 -type f | wc -l)
ok "arquivos no diretorio servido: $ANTES -> $DEPOIS (antigos preservados)"

passo "5/7 Pre-comprimindo (.gz) e podando antigos"
bash "$APP_DIR/scripts/optimize_static_assets.sh" "$SERVED_DIR"
find "$SERVED_DIR" -maxdepth 1 -type f -mtime +"$RETENCAO_DIAS" -delete
ok "retencao de $RETENCAO_DIAS dias aplicada ($(find "$SERVED_DIR" -maxdepth 1 -type f | wc -l) arquivos restantes)"
chmod -R a+rX /var/www/mega12-served

passo "6/7 Reiniciando aplicacao"
pm2 restart "$PM2_APP" --update-env >/dev/null
pm2 describe "$PM2_APP" | grep -E 'status|restarts' | sed 's/^/    /'

# O backend abre o SQLite, faz backup preventivo e so entao sobe a porta.
# Em producao isso leva ~9 s, entao esperamos a porta responder em vez de
# dormir um tempo fixo (era a causa de falsos negativos no health check).
SAUDE="000"
for tentativa in $(seq 1 30); do
  SAUDE=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORTA/api/health" || true)
  [ "$SAUDE" = "200" ] && break
  sleep 1
done
echo "    porta $PORTA respondeu em ${tentativa}s (status $SAUDE)"

passo "7/7 Verificacao de saude"
RAIZ=$(curl -s -o /dev/null -w '%{http_code}' "https://grupomega.cloud/" || true)
JS=$(basename "$(ls "$APP_DIR"/web/dist/assets/index-*.js | head -1)")
ASSET=$(curl -s -o /dev/null -H 'Accept-Encoding: gzip' -w '%{http_code}' "https://grupomega.cloud/assets/$JS" || true)
BYTES=$(curl -s -o /dev/null -H 'Accept-Encoding: gzip' -w '%{size_download}' "https://grupomega.cloud/assets/$JS" || true)

echo "    /api/health .......... $SAUDE"
echo "    / (HTTPS) ............ $RAIZ"
echo "    /assets/$JS .. $ASSET ($BYTES bytes gzip)"
echo "    chunks servidos ...... $(find "$SERVED_DIR" -maxdepth 1 -name '*.js' | wc -l)"

if [ "$SAUDE" != "200" ] || [ "$RAIZ" != "200" ] || [ "$ASSET" != "200" ]; then
  echo -e "\n\033[1;31mFALHA NA VERIFICACAO.\033[0m Rollback do codigo:" >&2
  echo "    git -C $APP_DIR reset --hard $REV_ANTES && pm2 restart $PM2_APP" >&2
  exit 1
fi

passo "Deploy concluido"
echo "    commit: $(git -C "$APP_DIR" rev-parse --short HEAD) — $(git -C "$APP_DIR" log -1 --pretty=%s)"
