# Testes locais do App Rafael — 01/12/2026

## Escopo

Validação do código local em `C:\Users\Josue\Documents\App Rafael` após o mapeamento visual da conta Mega 12 no SULTS. Nenhuma requisição de escrita foi feita no SULTS. Os testes de backend trabalharam com bancos temporários; o teste de depósitos copiou o SQLite local para diretório temporário antes de gravar os dados de teste.

| Área | Comando | Resultado | Comportamento efetivamente comprovado |
|---|---|---|---|
| Comunicados | `node backend/tests/test_franchise_announcements.js` | PASSOU | Restrição atual a root; rejeição de destinatário inexistente; publicação, listagem, arquivamento e auditoria; segundo arquivamento retorna conflito. |
| Metas | `npm --prefix backend run test:goals` | PASSOU | Importação idempotente, vínculos de unidades, persistência, autenticação, conflitos e atomicidade em banco temporário. |
| BI de unidades (API) | `npm --prefix backend run test:units-bi` | PASSOU | Histórico, período, vínculos, metas, fechamentos aprovados e autorização em banco temporário. |
| Memorandos | `npm --prefix backend run test:calendar-memos` | PASSOU | Persistência, autoria, versões, concorrência, validações e permissões em banco temporário. |
| Fechamento/depósitos | `npm --prefix backend run test:store-deposits` | PASSOU | Tipos de movimentação, despesa no financeiro após aprovação, desconto único no caixa e proteção contra segunda aprovação em cópia isolada do banco. |
| BI de unidades (cálculos web) | `npm --prefix web run test:units-bi` | PASSOU | Histórico multianual, metas salvas, cobertura, ausência de dados, pagamentos e prevenção de duplicação. |
| Compilação web | `npm --prefix web run build` | PASSOU COM AVISO | TypeScript e Vite compilaram; bundle principal de aproximadamente 4,65 MB gerou aviso de tamanho. O build não testa interação real no navegador. |

## Diferenças frente à referência SULTS

- **Comunicados: PARCIAL.** O teste confirma publicação e arquivamento apenas para root. A referência autenticada mostra recebidos/lidos, categorias, destinatários por unidades e pessoas, modelos, relatórios, configurações e assistente de seis etapas. Não existem testes locais desses fluxos porque ainda não estão implementados.
- **Unidades/metas e memorandos: PARCIAL como paridade SULTS.** Os testes comprovam comportamentos próprios do ERP. Não comprovam cadastro de unidade com CNPJ ou sem CNPJ, acesso por papel ao módulo SULTS nem eventos de agenda e reuniões.
- **Checklist, Compras, Universidade, Implantação, Analytics, Jornada, NES, NPS, Termos LGPD e Pessoas/Docs: NÃO TESTÁVEIS como módulos completos.** A maioria das páginas no menu Franquias renderiza `FranchiseDraftForm.tsx` apenas no estado React e não dispõe de persistência funcional por módulo. Não registrar estes módulos como aprovados por causa de um build verde.

## Limites e próximos testes

1. Criar contratos de API e banco próprios para os fluxos priorizados e seus testes de comportamento em banco temporário, começando por leitura de Comunicados por unidade e Checklist.
2. Validar no navegador local os caminhos de usuário root, gestor e loja com contas de teste e conferir erros, recarga, teclado e telas pequenas. Nenhum teste de interface ponta a ponta foi executado nesta rodada.
3. Conferir os fluxos de SULTS que exigem salvar apenas com registros de teste autorizados. A observação anterior do SULTS foi de leitura; não comprova validação depois de salvar nem permissões de outros perfis.

## Estado do trabalho preexistente

Foi preservada a alteração já presente em `backend/src/repositories/goalsRepository.js`. Esta rodada não modificou código de aplicação nem dados de produção. O relatório documenta resultados observados dos comandos acima; não representa uma certificação geral do ERP.

## Execução posterior: implementação de Comunicados e Checklists

Após a rodada descrita acima, houve alterações no código local. O estado anterior de Comunicados e Checklists nas seções anteriores permanece como registro histórico.

| Comando | Resultado | Evidência |
|---|---|---|
| `node backend/tests/test_franchise_announcements.js` | PASSOU | Publicação, destinatário selecionado, leitura persistida/idempotente, negação de acesso entre lojas, permissão de gestão, arquivamento e auditoria. Banco temporário. |
| `node backend/tests/test_franchise_checklists.js` | PASSOU | Criação do modelo, agendamento, isolamento entre lojas, transições, respostas completas e validação pela diretoria. Banco temporário. |
| `node backend/tests/test_franchise_purchases.js` | PASSOU | Cadastro de material, cálculo do preço no servidor, isolamento por unidade, aprovação, separação e recebimento. Banco temporário. |
| `node backend/tests/test_franchise_agenda.js` | PASSOU | Cadastro, ordem dos horários, visibilidade por loja e conclusão com registro de reunião. Banco temporário. |
| `node backend/tests/test_franchise_projects.js` | PASSOU | Projeto por loja, responsável vinculado, isolamento, envio da tarefa, aprovação e fechamento condicionado. Banco temporário. |
| `node backend/tests/test_franchise_analytics.js` | PASSOU | Agregação de respostas e pedidos persistidos, contagem por unidade e isolamento por loja. Banco temporário. |
| `node backend/tests/test_franchise_evidence.js` | PASSOU | Upload, leitura de imagem cifrada, isolamento por loja e bloqueio após conclusão. Banco e arquivos temporários. |
| `node backend/tests/test_franchise_university.js` | PASSOU | Criação de curso por unidade, visibilidade da loja e progresso individual idempotente. Banco temporário. |
| `node backend/tests/test_franchise_surveys.js` | PASSOU | NES e NPS mensais, resposta única, isolamento, grupos pequenos suprimidos e cálculo do NPS. Banco temporário. |
| `node backend/tests/test_franchise_journeys.js` | PASSOU | Jornada por unidade, validação de responsável/prazo, conclusão e trilha de eventos. Banco temporário. |
| `node backend/tests/test_franchise_terms.js` | PASSOU | Versão nova sem apagar histórico, público por unidade, registro de ciência/consentimento, revogação e auditoria. Banco temporário. |
| `node backend/tests/test_franchise_directory.js` | PASSOU | Arquivos e nomes cifrados, acesso restrito por unidade e bloqueio de arquivo pessoal para a loja. Banco e arquivos temporários. |
| `node backend/tests/test_franchise_units.js` | PASSOU | Cadastro/edição individual, isolamento por loja e proteção ao desativar unidade com usuário ativo. Banco temporário. |
| `npm --prefix web run build` | PASSOU COM AVISO | TypeScript e Vite; persiste o aviso de bundle grande. O build não verifica interação no navegador. |

Os 13 módulos do menu Franquias têm testes de integração HTTP em banco temporário; faltam testes de interface com sessões reais e a verificação dos fluxos completos após salvar no SULTS. Nenhuma operação foi escrita no SULTS.

## Retomada do ambiente local

O backend foi iniciado em `http://127.0.0.1:3002` com cópia isolada de `backend/data/mega12.db` e a interface Vite em `http://127.0.0.1:5173`. A página inicial e `/api/health` responderam HTTP 200; as rotas de Unidades, pesquisas e Termos responderam HTTP 401 sem credenciais, confirmando que a autenticação é exigida. Esses processos de desenvolvimento dependem da sessão local estar em execução.

## Teste no Chrome com contas e dados fictícios

`npm --prefix backend run test:franchise-ui` recompila o frontend e inicia Chrome em perfil isolado, API local em porta temporária e SQLite temporário com três usuários fictícios: diretoria, loja A e loja B. A execução terminou com sucesso. Nenhum dado de teste foi inserido no banco habitual nem no SULTS.

| Fluxo pela interface | Resultado observado |
|---|---|
| Navegação/permissões | Diretoria abriu 13 módulos; loja A abriu as 12 páginas permitidas; Pessoas/Docs não abriu sem permissão individual. Nenhuma dessas páginas apresentou alerta de erro nessa rodada. |
| Unidades | Diretoria cadastrou uma loja; o registro permaneceu após recarga. Loja A não viu nem pôde editar a nova loja. |
| Comunicados | Diretoria publicou para loja A; loja A confirmou leitura, persistida após recarga; loja B não recebeu o comunicado. |
| Compras de Insumos | Diretoria cadastrou produto; loja A pediu duas unidades; diretoria aprovou e separou; loja A confirmou recebimento. Produto, pedido e estados persistiram após recarga. |
| Checklists | Diretoria criou modelo, agendou vistoria para loja A; loja iniciou, respondeu e enviou; diretoria validou. Modelo, agendamento e respostas persistiram após recarga. |
| Jornada | Diretoria criou trilha para loja A; loja concluiu atividade com anotação; diretoria encerrou. Os estados persistiram após recarga. |
| NES/NPS | Loja A respondeu uma vez a cada pesquisa; resposta permaneceu após recarga e os indicadores de amostra inferior a cinco ficaram suprimidos. |
| Termos LGPD | Diretoria publicou termo de consentimento **fictício** somente para loja A; loja consentiu e revogou; diretoria consultou a trilha de revogação. |
| Layout móvel | As 13 páginas da diretoria não produziram rolagem horizontal da página na largura de 390 px. Isso não avalia legibilidade, toques nem uso em aparelho físico. |

**Limites:** Agenda, Universidade, Implantações, Analytics e Pessoas/Docs tiveram navegação pela interface e contratos HTTP testados separadamente, mas esta execução não percorreu todos os formulários dessas páginas no Chrome. Não houve teste de teclado, leitor de tela, outros tamanhos móveis, contas reais da Mega 12 ou gravação no SULTS. A conformidade jurídica dos termos fictícios não foi avaliada.
