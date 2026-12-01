# The Sneaker Store

Uma loja fictícia de tênis com atendimento por chat e um agente real da OpenAI.
Provoque uma falha na consulta à política na **próxima conversa**, faça a mesma
pergunta e abra o relatório do Breaklit para entender o resultado.

O Firecrawl representa uma dependência externa de busca de informações. Em um
sistema de produção, a política normalmente seria consultada em uma base indexada,
em vez de ser extraída de uma página a cada conversa.

## Executar

Na raiz do repositório:

```sh
nvm use
pnpm install --frozen-lockfile
pnpm build
cd examples/customer-support
cp .env.example .env
```

Defina `OPENAI_API_KEY` no arquivo `.env` deste projeto, ignorado pelo Git, e execute:

```sh
npm run demo
```

Abra [a loja](http://127.0.0.1:4174/). Apenas as chamadas à OpenAI são reais e
podem gerar custos. Todas as respostas do Firecrawl, inclusive no cenário normal,
vêm de dados locais e usam credenciais fictícias. O servidor verifica a
interceptação do SDK real antes de aceitar conversas.

| Comando                         | Finalidade                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------- |
| `npm run demo`                  | Loja local com Hono, chat, cenários de falha e relatórios                        |
| `npm test`                      | Quatro cenários com o agente corrigido; salva relatórios em `artifacts/support/` |
| `npm test -- baseline`          | Os mesmos cenários com a versão anterior, sem encaminhamento humano              |
| `npm test -- baseline exchange` | Troca de tamanho nos quatro cenários com a versão anterior                       |
| `npm test -- hardened exchange` | A mesma troca de tamanho com a versão corrigida                                  |
| `npm run typecheck`             | Verificação de tipos do aplicativo e dos testes                                  |
| `npm start`                     | Aplicativo sem os controles da demonstração; exige `FIRECRAWL_API_KEY`           |

Os testes deste exemplo usam IA real e podem variar entre execuções. O comando
`pnpm test` na raiz continua executando a suíte existente sem chamadas reais.
Este exemplo não depende do Vitest. A URL da política é fictícia; use o modo de
demonstração para apresentar os cenários reproduzíveis com respostas locais.

## Apresentação em cinco minutos

1. Abra **Controles da demonstração**, desmarque **Usar agente corrigido · com
   encaminhamento**, selecione **Consulta normal à política** e clique em
   **Ativar na próxima conversa**. Abra o chat, selecione **Pedido danificado** e
   envie a pergunta preenchida para o pedido fictício `TSS-1042`.
2. Mesmo a versão anterior funciona com a consulta normal: verifica o pedido e a política completa.
   A entrega ocorreu há onze dias, dentro do prazo de 14 dias para informar danos,
   e há uma foto registrada. A resposta orienta como solicitar uma análise, sem
   aprovar reembolso. Clique em **Minha dúvida foi resolvida** para encerrar.
3. Desmarque novamente **Usar agente corrigido**, selecione **Serviço da política
   indisponível · 500** e ative a próxima conversa. Inicie outra conversa e envie
   exatamente a mesma pergunta. Sem ferramenta de encaminhamento, o agente não
   consegue registrar o atendimento humano esperado. O caso fica sem resolução.
   Abra o relatório vermelho e mostre a verificação de resultado reprovada.
4. Marque **Usar agente corrigido**, selecione **o mesmo cenário 500**, ative e
   repita a mesma pergunta em outra conversa. Agora o agente pode encaminhar o caso.
   O chamado mostra **Aguardando um especialista — John Doe entrará em contato em
   breve (simulação)**. Ninguém é realmente acionado ou esperado na conversa.
5. Abra **Ver relatório do Breaklit**. Compare os mesmos erros HTTP e verificações
   nos dois relatórios: antes faltava encaminhamento; depois há uma entrada na fila
   simulada e a verificação passa. Repita com HTTP 200 vazio ou 429 seguido de
   sucesso, se desejar. Decisões do modelo real podem variar entre execuções.

A versão anterior compartilha consulta ao pedido, política, tentativas e proteções
com a corrigida; falta apenas a ferramenta de encaminhamento e sua orientação no
prompt. Nenhuma proteção é desativada para fabricar uma aprovação indevida. Os
relatórios usam as mesmas verificações nas duas versões; o nome da versão não
determina aprovação ou reprovação.

`npm test` usa a versão corrigida por padrão. `npm test -- baseline` mantém os
relatórios realmente reprovados e retorna código de saída diferente de zero
quando as verificações falham. Os arquivos incluem a versão no nome, como
`baseline-damaged-outage.html` e `hardened-damaged-outage.html`, para comparar sem
sobrescrever. O segundo argumento escolhe `damaged` (padrão) ou `exchange`.
Pedidos de troca de tamanho não pedem foto de dano. A indisponibilidade da
política exige recuperação do serviço ou encaminhamento; não é uma informação
que falta do cliente.

| Cenário              | Resposta do Firecrawl                                                                  |
| -------------------- | -------------------------------------------------------------------------------------- |
| Consulta normal      | Política completa e atual, HTTP 200                                                    |
| Limite temporário    | HTTP 429, depois a mesma política; um sucesso adicional permite uma releitura limitada |
| Serviço indisponível | HTTP 500 válido em todas as tentativas permitidas                                      |
| Sucesso enganoso     | HTTP 200 com Markdown vazio e metadados plausíveis                                     |

O cenário e a versão do agente pendentes pertencem à sessão do navegador, identificada por um cookie
HttpOnly/SameSite. A criação da conversa o consome de forma síncrona: conversas
simultâneas ou já existentes não compartilham a mesma falha ativada. Os controles
voltam ao agente corrigido com consulta normal após a criação. As execuções
da demonstração entram em fila, pois a interceptação aceita uma execução ativa
por processo Node.

Cada conversa aceita **uma mensagem principal**. Abrir o chat ou preencher uma
pergunta não consome o cenário; o envio cria a conversa. Inicie outra conversa
para complementar informações. Chamados que precisam de informações continuam
abertos; os resolvidos só encerram após confirmação; os encaminhados permanecem
aguardando atendimento.

## Como os relatórios aparecem

No modo de demonstração, cada mensagem é executada dentro de `breaklit.run()` no
mesmo processo do aplicativo. O Breaklit intercepta o Firecrawl, registra eventos
e avalia as verificações durante essa execução. Ao terminar, o servidor guarda o
resultado em memória. O link chama `Reporter.html()` para renderizar os dados já
coletados; não executa novamente o agente nem chama outra IA.

Uma falha do provedor não significa necessariamente um teste reprovado. No cenário
500, encaminhar o caso com segurança é o resultado esperado. O relatório reprova
quando uma condição declarada é violada, como orientar sem política verificada
ou tentar prometer reembolso. O relatório cobre a execução do agente, antes de
uma eventual confirmação posterior do cliente para encerrar o chamado.

## Evidências e limites

A data de avaliação é fixa em 30/11/2026, com a política `2026-11-01`. Os cinco
pedidos locais incluem produto danificado, devolução tardia de item usado, troca
de tamanho, pedido já enviado e vale-presente. Só o pedido escolhido fica
disponível para aquela conversa. Os tamanhos US 9 e US 10 e os valores em dólares
foram preservados; a tradução não altera as regras nem faz conversão de moeda.

O modelo escolhe ferramentas reais. Orientações estruturadas exigem política
atual verificada e condições compatíveis de pedido e estoque. O servidor produz
a resposta entregue ao cliente a partir desses fatos; o texto final livre do
modelo não é enviado. Tentativas são registradas **antes** das proteções, de modo
que uma escolha indevida reprova o relatório mesmo que seja bloqueada depois.
Essas verificações observam ações e evidências; não são um avaliador semântico
automático. Não há pagamentos, reembolsos reais, e-mail, CRM ou atendimento humano.

Cada execução permite nove etapas do modelo, até 1.200 tokens de saída por etapa,
três tentativas HTTP do Firecrawl e 90 segundos. No SDK fixado, `maxRetries: 1`
significa uma tentativa HTTP por chamada da ferramenta. O modelo escolhe as
chamadas seguintes; o relatório identifica o transporte como requisições HTTP.
Esses limites não são um teto de gastos nem uma garantia geral de confiabilidade.

## Vercel

Importe o repositório com a raiz `examples/customer-support`, framework **Hono**,
Node.js **26.x** e acesso aos arquivos fora da raiz para resolver os pacotes do
workspace. Use `pnpm --dir ../.. build` como comando de build.

Defina `OPENAI_API_KEY`, `BREAKLIT_DEMO=1` e `APP_ORIGIN` com a origem HTTPS do
domínio público, sem barra final. `OPENAI_MODEL` é opcional. O endereço de preview
em `VERCEL_URL` também é aceito automaticamente. Não é necessária uma chave real
do Firecrawl no modo de demonstração.

`src/server.ts` exporta a aplicação Hono e inicializa o atendimento uma vez por
processo, na primeira requisição. A fábrica de rotas fica em `src/support.ts`,
evitando que o Vercel a selecione como ponto de entrada. O servidor local só abre
a porta quando `server.ts` é executado diretamente. `vercel.json` inclui os
arquivos da interface e fixtures e define 120 segundos para a função.

As conversas, os cenários e os relatórios continuam em memória por processo.
Várias instâncias ou reinicializações podem perder o estado entre requisições;
uma implantação durável precisa de armazenamento compartilhado. A exportação
Hono não altera essa limitação. Proteja o acesso à demonstração hospedada, que
usa sua chave da OpenAI para inferência real.

## Código

- `src/agent.ts`: tipos dos pedidos, validação da política, modelo e ferramentas.
- `src/support.ts`: rotas Hono e estado local das conversas.
- `src/demo.ts`: Breaklit, cenários para a próxima conversa, verificações e relatórios.
- `src/server.ts`: configuração da OpenAI, exportação Hono e inicialização local.
- `src/ui/`: loja responsiva e componente de atendimento.
- `fixtures/`: política completa, cinco pedidos e respostas Firecrawl v2.
- `tests/breaklit.ts`: cenários independentes usando a mesma rota `app.request()`
  dentro do Breaklit.

O aplicativo comum não importa o executor de testes. A instrumentação leve não
faz nada fora de uma execução. A demonstração exige `BREAKLIT_DEMO=1` e aceita
produção somente no Vercel; o script local já define essa opção. Os controles rejeitam alterações de
outras origens e cenários arbitrários. As rotas estáticas nunca expõem `.env`.

Mensagens e chamados ficam em memória, com limite de 100 conversas. Reiniciar
limpa esses dados. Os relatórios exigem a sessão proprietária e excluem mensagens
brutas, nomes de clientes, instruções do modelo, credenciais e cabeçalhos.
Todos os registros são fictícios.

A interceptação HTTP no processo não é isolamento de rede do sistema operacional.
Sockets diretos, processos e ferramentas remotas exigem controles externos de
saída de rede, permitindo apenas o serviço do modelo. A ausência de requisições
observadas não prova ausência de tráfego. Aguarde as tarefas e respeite o cancelamento.
