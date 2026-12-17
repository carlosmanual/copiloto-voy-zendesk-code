# Copiloto Voy – Zendesk

Extensão do Chrome que serve de copiloto para os nutricionistas no plantão do Zendesk. Em vez de ficar trocando de aba para descobrir o que o paciente comprou, um clique abre um painel com **medicamento, plano, dosagem, valores e IDs** de cada pedido do ticket.

![Painel do Copiloto](docs/install/06-painel-pedidos.png)

> Imagens com dados fictícios, geradas a partir da página de teste em `dev/`.

## O que ela faz

- Lê os eventos **Order completed** do *Histórico de interações* do ticket aberto (passa o mouse em cada um e lê o tooltip, sozinha).
- Mostra um card por pedido, do mais recente ao mais antigo: foto do medicamento, **plano** (Platinum, Premium ou Essential), dosagem, frequência, total, desconto, cupom, pagamento, recorrência e nº de pedidos do paciente.
- **Copiar resumo** devolve o pedido em texto pronto para colar na nota do ticket; os IDs (pedido, assinatura, SKU, variante, checkout) têm botão de copiar em *Detalhes técnicos*.
- O painel arrasta pelo cabeçalho, lembra a leitura do ticket enquanto a aba estiver aberta e **Atualizar** lê de novo.

- **Pedidos que não aparecem no histórico:** o copiloto clica em *Ver mais detalhes* no contexto do cliente, abre `/agent/users/{id}/related`, lê as tabelas *Orders* e *Products*, junta com o que veio do histórico (por Order id) e volta ao ticket.
- **Copiar dados para planilha:** copia uma linha por pedido, pronta para colar no Google Sheets: Data do plantão (hoje), Data de abertura do ticket, Nutricionista (vazio), Turno (Manhã antes das 12h, Tarde depois), E-mail do paciente, Ticket, Plano / Modelo, Data order.
- O painel fica no canto esquerdo, arrasta pelo cabeçalho e minimiza no botão **–**.

**Privacidade:** tudo roda dentro da página. Sem armazenamento e sem permissões além de ler `*.zendesk.com/agent/*`. Única rede: leituras (GET) da API do próprio Zendesk, com a sessão do agente, para data do ticket, e-mail e data dos pedidos.

## Instalação (3 minutos)

Requer Google Chrome 105 ou mais novo.

### 1. Baixe o projeto

Em **Code → Download ZIP** no GitHub e descompacte, ou:

```bash
git clone https://github.com/carlosmanual/zendesk_copilot.git
```

Guarde a pasta `zendesk_copilot` num lugar fixo (ex.: Documentos). O Chrome lê a extensão direto dela, então não apague nem mova a pasta depois.

### 2. Ligue o Modo do desenvolvedor

Abra `chrome://extensions` e ligue **Modo do desenvolvedor**, no canto superior direito.

![Passo 2](docs/install/01-modo-desenvolvedor.png)

### 3. Carregue a extensão

Clique em **Carregar sem compactação**.

![Passo 3](docs/install/02-carregar-sem-compactacao.png)

### 4. Escolha a pasta

Selecione a pasta `zendesk_copilot` (a que contém o `manifest.json`) e clique em **Abrir**.

![Passo 4](docs/install/03-selecionar-pasta.png)

### 5. Confira que está ativa

"Copiloto Voy – Zendesk" deve aparecer na lista com a chave ligada. Dica: no ícone de quebra-cabeça da barra do Chrome, clique no alfinete para fixá-la.

![Passo 5](docs/install/04-extensao-ativa.png)

### 6. Use no Zendesk

Abra um ticket em `https://SUA-EMPRESA.zendesk.com/agent/tickets/…` (se já estava aberto, recarregue a página). O mascote **Copiloto de Plantão** aparece no canto inferior esquerdo.

![Passo 6](docs/install/05-botao-copiloto.png)

Clique nele (ele fica translúcido enquanto lê): o painel lê os pedidos (alguns segundos) e mostra os cards. Clique de novo no botão, ou em **Fechar**, para esconder.

> As telas dos passos 2 a 5 são **ilustrações** da interface do Chrome; o visual real varia um pouco com a versão e o idioma. O botão e o painel (passo 6) são a extensão de verdade rodando na página de teste.

## Enviar para o time

Veja [docs/PUBLICAR.md](docs/PUBLICAR.md): publicação na Chrome Web Store (privada ou não listada) ou envio do ZIP gerado por `bash dev/pack.sh`.

## Dúvidas comuns

| Situação | O que fazer |
|---|---|
| O botão não aparece | Recarregue a aba do Zendesk. Confira em `chrome://extensions` se a extensão está ligada e a URL é `…zendesk.com/agent/tickets/<número>`. |
| "Nenhum pedido neste ticket" | O ticket não tem evento Order completed, ou o *Histórico de interações* não está aberto na barra lateral. |
| "Não consegui ler os detalhes" | Clique em **Atualizar**. Se persistir, passe o mouse manualmente sobre um Order completed e tente de novo. |
| O Zendesk da equipe usa domínio próprio | Troque `https://*.zendesk.com/agent/*` (e `https://*.zendesk.com/*`) pelo seu domínio no `manifest.json` e clique no ícone de recarregar da extensão em `chrome://extensions`. |
| Atualizei os arquivos | Em `chrome://extensions`, clique no ícone de recarregar do card da extensão e recarregue o Zendesk. |
| Plano aparece como "não identificado" | O pedido veio sem *Variant*. O plano nunca é adivinhado. |

## Regras de negócio

- **Plano** vem só do *Variant*: contém `mounjaro` → **Platinum**; contém `wegovy` → **Premium**; qualquer outro → **Essential**; vazio → não identificado.
- **Medicamento** é o trecho depois de `voy-br-` no *Variant* (senão no *Product id*, senão no *Name*).
- Foto do medicamento: Mounjaro, Wegovy, Semavy, Semaclique, Ozivy e Bupropiona. Sem foto, aparece a inicial.
- Desconto zero não é exibido. Pedido com vários produtos mostra os dados do primeiro.

## Estrutura

```
manifest.json   MV3: só content script em *.zendesk.com/agent/*
content.js      leitura dos tooltips, regras de negócio e painel (sem dependências)
styles.css      marca Voy: Olive/Stone, Season Mix e NB International Pro
img/            fotos recortadas dos medicamentos (200×300), mascote, logo Voy e ícones
fonts/          Season Mix Regular, NB International Pro Light e Medium
docs/            PUBLICAR.md, imagens de instalação, publicação e da loja
dev/            página de teste local (dados fictícios), gerador das imagens e pack.sh (zip)
```

### Testar sem o Zendesk

Abra no Chrome `dev/agent/tickets/4821/index.html` (adicione `?auto` para o painel abrir sozinho). A página simula o Histórico de interações com três pedidos fictícios e carrega o `content.js` real. Para regenerar as imagens do passo a passo: `bash dev/shots.sh`.

### Adicionar um medicamento

1. Recorte a foto em proporção 2:3, salve em `img/<nome>.jpg` (200×300).
2. Inclua `<nome>` (minúsculo, sem acento) na lista `AVATARS` do `content.js`.

## Marca e fontes

Cores e tipografia seguem o Brand Guidelines da Voy. Os arquivos de fonte e o logo são ativos de marca da Voy: mantenha este repositório privado.


## Atualização automática

O código (`content.js` e `styles.css`) é buscado de https://github.com/carlosmanual/copiloto-voy-zendesk-code (público, sem fontes nem logo) ao instalar, ao abrir o Chrome e a cada 30 minutos. Para publicar uma mudança, basta dar push nesse repositório; quem usa recebe sozinho, e basta recarregar a aba do Zendesk. Sem internet, vale a última versão baixada (ou a empacotada).

**Uma vez por máquina:** em `chrome://extensions`, abra **Detalhes** da extensão e ligue **Permitir scripts de usuário**. Sem isso o painel não aparece. Mudanças em `manifest.json`, `background.js`, imagens ou fontes ainda exigem atualizar a pasta da extensão.


## Envio direto para a planilha

O botão **Copiar dados para planilha** copia a linha e, se `SHEET_ENDPOINT` estiver preenchido no `content.js`, também grava na aba **Base** da planilha, na primeira linha livre a partir da coluna A. A coluna Ticket leva o link do ticket.

Configuração (uma vez, pelo dono da planilha):
1. Em script.google.com, crie um projeto e cole `apps-script/Code.gs`. Troque `TOKEN`.
2. **Implantar > Nova implantação > App da Web**: executar como **você**, acesso **qualquer pessoa da organização** (nunca "Qualquer pessoa": o repositório de código é público).
3. Copie a URL `/exec` e o `TOKEN` para `SHEET_ENDPOINT` e `SHEET_TOKEN` no `content.js` do repositório de código. Quem usa precisa estar logado na conta Google da organização no Chrome.
