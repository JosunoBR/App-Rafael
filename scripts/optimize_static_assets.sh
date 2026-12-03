#!/usr/bin/env bash
#
# Pre-comprime os assets estaticos do build para o Nginx servir via gzip_static.
#
# Por que existe: com "gzip_static on" o Nginx entrega o arquivo .gz pronto,
# sem gastar CPU comprimindo a cada requisicao. Mas o Vite gera apenas o
# arquivo original; quem cria o .gz e este script.
#
# Quando rodar: sempre depois de "npm run build" (local ou no servidor).
# E seguro rodar varias vezes: so recompila o que mudou e remove .gz orfaos.
#
# Uso:
#   ./scripts/optimize_static_assets.sh            # usa web/dist/assets
#   ./scripts/optimize_static_assets.sh /caminho   # diretorio alternativo
#
set -euo pipefail

ASSETS_DIR="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/web/dist/assets}"

if [ ! -d "$ASSETS_DIR" ]; then
  echo "ERRO: diretorio de assets nao encontrado: $ASSETS_DIR" >&2
  echo "Rode 'npm run build' em web/ antes deste script." >&2
  exit 1
fi

if ! command -v gzip >/dev/null 2>&1; then
  echo "ERRO: gzip nao instalado." >&2
  exit 1
fi

cd "$ASSETS_DIR"

criados=0
atualizados=0
removidos=0

# 1. Compacta assets textuais (JS, CSS, SVG, JSON, HTML, map).
#    Nao tocamos em imagens/fontes: ja sao comprimidas e gzip pioraria o tamanho.
while IFS= read -r -d '' arquivo; do
  destino="${arquivo}.gz"

  # O GNU gzip copia o mtime do arquivo original para o .gz, entao a
  # comparacao correta e "o original nao e mais novo que o .gz".
  if [ -f "$destino" ] && [ ! "$arquivo" -nt "$destino" ]; then
    continue
  fi

  if [ -f "$destino" ]; then
    gzip -9 -f -k "$arquivo"
    atualizados=$((atualizados + 1))
  else
    gzip -9 -k "$arquivo"
    criados=$((criados + 1))
  fi
done < <(find . -maxdepth 1 -type f \
  \( -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.json' \
     -o -name '*.html' -o -name '*.map' -o -name '*.txt' -o -name '*.xml' \) \
  -print0)

# 2. Remove .gz orfaos (build antigo que nao existe mais).
while IFS= read -r -d '' destino; do
  origem="${destino%.gz}"
  if [ ! -f "$origem" ]; then
    rm -f "$destino"
    removidos=$((removidos + 1))
  fi
done < <(find . -maxdepth 1 -type f -name '*.gz' -print0)

# 3. Deixa legivel para o usuario do Nginx (www-data).
chmod 644 ./*.gz 2>/dev/null || true

echo "assets: $ASSETS_DIR"
echo "  .gz criados:      $criados"
echo "  .gz atualizados:  $atualizados"
echo "  .gz orfaos removidos: $removidos"
echo "  total .gz agora:  $(find . -maxdepth 1 -type f -name '*.gz' | wc -l)"

# 4. Resumo de economia (opcional, so informativo).
if command -v awk >/dev/null 2>&1; then
  bruto=$(find . -maxdepth 1 -type f ! -name '*.gz' -printf '%s\n' 2>/dev/null | awk '{s+=$1} END {print s+0}')
  comprimido=$(find . -maxdepth 1 -type f -name '*.gz' -printf '%s\n' 2>/dev/null | awk '{s+=$1} END {print s+0}')
  if [ "$bruto" -gt 0 ]; then
    echo "  bruto: ${bruto} bytes | gzip: ${comprimido} bytes"
    awk -v b="$bruto" -v c="$comprimido" 'BEGIN { printf "  reducao: %.1f%%\n", (1 - c / b) * 100 }'
  fi
fi
