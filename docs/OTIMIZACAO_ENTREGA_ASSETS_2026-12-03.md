# Otimização de entrega de assets — gzip e cache no Nginx

**Data:** 03/12/2026
**Servidor:** `grupomega.cloud` (179.199.151.29) — Nginx 1.28.3, 1 vCPU, 3,9 GB RAM
**Escopo:** apenas camada de transporte (Nginx). Nenhuma alteração em código de aplicação, build ou banco.

---

## 1. Problema identificado

O `gzip` estava declarado como `on` no `/etc/nginx/nginx.conf`, porém a diretiva `gzip_types` permanecia comentada. Com isso o Nginx aplicava o padrão interno, que cobre **apenas `text/html`**.

Resultado medido antes da correção:

| Recurso | Resposta |
|---|---|
| `/` (HTML) | `Content-Encoding: gzip` |
| `/assets/index-*.js` | `Content-Length: 4705051`, sem encoding |
| `/assets/index-*.css` | `Content-Length: 287374`, sem encoding |

Os 4,5 MB de JavaScript — que contêm todo o sistema — trafegavam sem compressão.

Problema secundário: os assets possuem hash no nome (`index-C76VcKI0.js`), mas eram entregues com `Cache-Control: public, max-age=0`, forçando revalidação a cada visita e redownload completo a cada deploy.

---

## 2. Alterações aplicadas

### 2.1 `/etc/nginx/nginx.conf` (bloco `http`)

```nginx
gzip on;
gzip_vary on;
gzip_proxied any;
gzip_comp_level 6;
gzip_buffers 16 8k;
gzip_http_version 1.1;
gzip_min_length 1024;
gzip_types
    text/plain
    text/css
    text/xml
    text/javascript
    application/json
    application/javascript
    application/xml
    application/xml+rss
    application/manifest+json
    image/svg+xml;
```

- `gzip_vary on`: emite `Vary: Accept-Encoding`, evitando que caches intermediários entreguem conteúdo comprimido a cliente incompatível.
- `gzip_proxied any`: garante compressão de respostas vindas via `proxy_pass`, independentemente de cabeçalho `Via`.
- `gzip_min_length 1024`: não comprime respostas minúsculas (JSON de health, por exemplo), onde o ganho não paga o custo.

### 2.2 `/etc/nginx/sites-available/grupomega.cloud`

Bloco inserido antes do `location /` do servidor 443:

```nginx
location /assets/ {
    alias /var/www/app-rafael/web/dist/assets/;
    gzip_static on;
    add_header Cache-Control "public, max-age=31536000, immutable";
    add_header X-Content-Type-Options "nosniff";
    add_header X-XSS-Protection "1; mode=block";
    add_header X-Frame-Options "SAMEORIGIN";
    access_log off;
}
```

- `gzip_static on`: entrega o arquivo `.gz` pré-comprimido, com **custo zero de CPU por requisição**. O módulo `http_gzip_static_module` já está compilado no Nginx do servidor.
- `immutable` + 1 ano: correto porque o nome do arquivo muda a cada build. Elimina revalidação e permite cache permanente no navegador.
- Os cabeçalhos de segurança foram redeclarados no bloco porque, no Nginx, um `add_header` em nível filho **substitui** os herdados do `server`.
- `access_log off`: assets hasheados não precisam poluir o log de acesso.

### 2.3 `scripts/optimize_static_assets.sh` (novo)

Gera os `.gz` após cada build. Idempotente: só recompila o que mudou e remove `.gz` órfãos de builds antigos.

```bash
# após "npm run build" em web/
./scripts/optimize_static_assets.sh
```

Verificado em produção: primeira execução processa o que falta; execuções seguintes reportam `0 criados / 0 atualizados / 0 removidos`.

**Observação de robustez:** caso o script não seja executado após um deploy, o site **não quebra** — `gzip on` + `gzip_types` continua comprimindo dinamicamente. O `gzip_static` é apenas a otimização de CPU.

---

## 3. Resultado medido (requisições reais em produção)

| Recurso | Antes | Depois | Redução |
|---|---|---|---|
| `index-*.js` | 4.705.051 B (4,49 MB) | **1.630.838 B (1,56 MB)** | **−65,3%** |
| `index-*.css` | 287.374 B | **30.975 B** | **−89,2%** |
| Primeiro carregamento (JS+CSS+HTML) | ~4,99 MB | **~1,66 MB** | **−66,7%** |
| Soma de todos os assets | 5.370.131 B | **1.766.061 B** | **−67,1%** |

Cabeçalhos confirmados:

```
/assets/index-C76VcKI0.js
  HTTP/1.1 200 OK
  Content-Encoding: gzip
  Content-Length: 1630838
  Cache-Control: public, max-age=31536000, immutable
  Vary: Accept-Encoding
```

O `Content-Length` de 1.630.838 B coincide exatamente com o tamanho do arquivo `.gz` gerado por `gzip -9`, confirmando que o Nginx está servindo o arquivo pré-comprimido (e não comprimindo por requisição).

Tempo estimado de download:

| Conexão | Antes | Depois |
|---|---|---|
| 4G (10 Mbps) | ~4,0 s | **~1,4 s** |
| Internet de loja (5 Mbps) | ~8,0 s | **~2,7 s** |
| 3G ruim (1 Mbps) | ~40 s | **~13 s** |

---

## 4. Validação de integridade

| Verificação | Resultado |
|---|---|
| `nginx -t` | válida |
| `systemctl reload nginx` (sem downtime) | aplicado |
| `systemctl is-active nginx` | `active` |
| PM2 `mega12-sistema` | `online` |
| `GET /` | 200 |
| `GET /index.html` | 200 |
| `GET /api/health` | 200 |
| `GET /assets/index-*.js` | 200, gzip, 1.630.838 B |
| `GET /assets/naoexiste.js` | **404** (não cai no fallback SPA) |

---

## 5. Rollback

Backup dos arquivos originais em `/root/nginx-backup-20261203-124854/` (`nginx.conf` e `grupomega.cloud`).

```bash
cp -a /root/nginx-backup-20261203-124854/nginx.conf /etc/nginx/nginx.conf
cp -a /root/nginx-backup-20261203-124854/grupomega.cloud /etc/nginx/sites-available/grupomega.cloud
nginx -t && systemctl reload nginx
```

Os arquivos `.gz` podem permanecer no diretório sem efeito colateral quando `gzip_static` está desligado.

---

## 6. O que esta otimização NÃO resolve

- **Tempo de interpretação**: o navegador ainda precisa executar ~4,5 MB de JavaScript.
- **Bundle único**: continua baixando Financeiro, Metas, Pedidos e Franquias para quem usa apenas uma tela.
- **Latência de API** e tempo de resposta do backend.

O próximo ganho estrutural é **code splitting por rota** (`React.lazy` + `Suspense`) e mover `exceljs`/`xlsx`/`jspdf` para `import()` dentro das funções de exportação. Hoje o projeto não possui nenhum `React.lazy` nem `import()` dinâmico — todo import é estático, e por isso o empacotador gera um único chunk.

---

## 7. Aviso sobre `scripts/deploy_vps_hostinger.sh`

Esse script reescreve `/etc/nginx/sites-available/grupomega.cloud` a partir de um heredoc interno (linhas 75–102) e **não inclui** o bloco `location /assets/`, além de não configurar SSL. Executá-lo desfaria esta otimização de cache e derrubaria o HTTPS. O deploy operacional deve continuar sendo feito de forma cirúrgica (`git fetch` → `git reset --hard` → `npm run build` → `./scripts/optimize_static_assets.sh` → `pm2 restart`).
