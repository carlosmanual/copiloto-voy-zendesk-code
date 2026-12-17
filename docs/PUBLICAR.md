# Publicar e distribuir para o time

Duas formas de colocar a extensão na mão dos outros nutricionistas.

| | Chrome Web Store (recomendado) | ZIP direto |
|---|---|---|
| Instalação | 1 clique em "Usar no Chrome" | 6 passos (ver [README](../README.md)) |
| Atualização | automática | cada pessoa recarrega manualmente |
| Custo e prazo | US$ 5 únicos na conta de desenvolvedor; análise do Google leva de horas a alguns dias | nenhum |

## Antes: gerar o .zip

```bash
bash dev/pack.sh
```

Gera `dist/copiloto-voy-zendesk-1.1.0.zip` com só o necessário (`manifest.json` na raiz). Suba o número de `version` no `manifest.json` a cada nova publicação.

## Chrome Web Store

Use uma conta Google da empresa. Na primeira vez, abra o [painel do desenvolvedor](https://chrome.google.com/webstore/devconsole), aceite os termos e pague a taxa única de US$ 5.

> As telas abaixo são **ilustrações** do painel; os nomes dos botões podem variar um pouco.

### 1. Novo item

![Novo item](publicar/01.png)

### 2. Upload do .zip

![Upload](publicar/02.png)

### 3. Preencher, escolher a distribuição e enviar

Antes de enviar, o painel pede:

- **Loja:** descrição (use a do README), categoria *Produtividade*, ícone `img/icon-128.png`, captura de tela `docs/store/screenshot-1280x800.png`.
- **Privacidade:** finalidade única ("mostrar os pedidos do paciente no ticket do Zendesk"); permissão de acesso a `*.zendesk.com` (necessária para ler o Histórico de interações); declarar que **não coleta nem transmite dados** (a extensão não faz chamadas de rede).
- **Distribuição → Visibilidade:** **Privada** (só testadores ou o domínio da empresa, se a conta for Google Workspace) ou **Não listada** (qualquer pessoa com o link). Para uma ferramenta interna com dados de paciente, prefira Privada; use Não listada só se o time não estiver no mesmo domínio.

![Distribuição](publicar/03.png)

### 4. Ativar e compartilhar

Depois da análise, o status passa a **Publicado**. Copie o link do item e envie ao time: cada pessoa abre o link e clica em **Usar no Chrome**. Recarregar a aba do Zendesk basta para o botão aparecer.

![Link](publicar/04.png)

## Alternativa sem loja: ZIP

Envie o `.zip` (ou o link do repositório) e peça para seguir o [passo a passo do README](../README.md#instalação-3-minutos). Funciona sem análise, mas cada pessoa precisa atualizar à mão e o Chrome mostra um aviso de extensão em modo desenvolvedor.
