# Inteligência de Bolso 💰

**Inteligência de Bolso** é um aplicativo mobile e web simples, moderno e eficiente para controle de finanças pessoais. Desenvolvido para facilitar o acompanhamento de receitas, despesas, gastos fixos e planejamentos mensais, o app sincroniza suas informações de forma segura na nuvem através do Google Sheets.

🌐 **Acesse a versão Web:** [inteligencia-de-bolso.web.app](https://inteligencia-de-bolso.web.app/)

---

## 🌟 Principais Funcionalidades

### 📊 Painel Financeiro (Dashboard)
- **Perfil e Menu do Usuário:** Nome do usuário exibido no topo com avatar clicável contendo menu suspenso com ícones, divisor e ações em linha única para incluir chave de API da IA, acessar a tela **Sobre** (com dados da conta logada, portfólio, GitHub, LinkedIn, e-mail de contato e copyright) e realizar logout rápido.
- **Botão Flutuante de Ação (FAB):** Adicione novos lançamentos a qualquer momento através do botão flutuante `+` fixado no canto inferior direito.
- **Visão Geral Instantânea:** Acompanhe o **Saldo atual** acumulado (mantido automaticamente na virada de mês) junto às entradas e despesas realizadas no período. Itens pendentes não alteram o saldo até serem pagos ou recebidos, pagamentos antecipados de contas com vencimento futuro já são descontados do saldo na data em que foram pagos, e abatimentos/estornos registrados no extrato do cartão também entram no cálculo.
- **Análise do Assistente IA (Tela Inicial):** Card inteligente no painel que exibe a projeção mensal consolidada (**Entradas**, **Saídas** e **Saldo final estimado**, diferenciando o resultado do mês do saldo acumulado total) com base na janela de **15 meses** (mês atual, 11 anteriores e 3 futuros). O assistente analisa datas reais de pagamento e recebimento, pagamentos antecipados, débitos atrasados de meses anteriores, dias de fechamento das faturas, compras e parcelas dos cartões e padrões recorrentes para gerar de 2 a 4 alertas classificados como **Crítica**, **Aviso** ou **Sugestão**. A análise fica salva no dispositivo, sendo resetada e gerada novamente automaticamente todo domingo ou sob demanda ao tocar em **Atualizar**, exibindo o progresso da consulta em tempo real.
- **Gráficos Interativos:**
  - **Principais Despesas (Pizza 3D):** Gráfico de pizza 3D destacando as 6 categorias com maiores gastos realizados no período. Ao tocar em uma fatia, a pizza gira automaticamente trazendo a fatia selecionada para frente e elevando-a com sombra projetada; ao tocar em uma legenda, além do destaque na pizza, abre uma janela detalhando todos os gastos daquela categoria (descrição, observações e valor). Tocar fora desfaz a seleção.
- **Modo Privacidade (Olhinho):** Os valores numéricos iniciam ocultos por padrão para maior segurança em locais públicos e podem ser exibidos ou ocultados com um único toque no Painel ou pela topbar nas telas principais.
- **Filtro por Período:** Seleção fácil de navegação agrupada por ano e mês ou visualização de todos os períodos.

### 📝 Controle de Lançamentos
- **Organização por Status:** Divisão clara entre transações **Pendentes**, **Recebidos** (entradas) e **Pagos** (saídas, incluindo itens **Isento/Cancelado** sem afetar o saldo), com totais alinhados à direita e seções recolhíveis para simplificar a visualização. O título e o filtro por tipo permanecem acessíveis durante a rolagem. Lançamentos (despesas e receitas) pendentes de meses anteriores permanecem visíveis em **Pendentes** independentemente do filtro aplicado.
- **Categorização Personalizada:** Seleção de categorias frequentes dos últimos meses ou criação instantânea de novas categorias.
- **Controle Acumulado e Extrato Completo de Cartão de Crédito:** Ao registrar um gasto no cartão de crédito (manualmente ou pela IA), cada compra é salva como um **item filho** no extrato da fatura (com data, descrição e valor), mantendo o total do cartão atualizado automaticamente e deixando as observações limpas. Ao tocar no lançamento do cartão, você pode:
  - Adicionar, editar ou excluir compras individuais (**Saída**) e também registrar **Entradas** (depósito/pagamento antecipado, estorno ou abatimento), mantendo o valor total real das compras na fatura e contabilizando automaticamente os depósitos como valor já pago (reduzindo apenas o saldo devedor restante).
  - Definir a **Data de Fechamento da Fatura**, garantindo que novas compras feitas a partir desse dia entrem automaticamente na fatura do mês seguinte.
  - Marcar itens como **Recorrentes / Parcelados** (assinaturas contínuas como Netflix/Spotify ou compras parceladas de 2x até 120x), replicando automaticamente nos meses seguintes. Ao editar ou excluir um item parcelado ou recorrente, todas as ocorrências vinculadas são atualizadas ou removidas em conjunto.
- **Gastos Fixos e Recorrência Automática:**
  - Cadastre contas com valor previsto ou deixe o valor em aberto (`0` / em branco) para preencher apenas quando o boleto chegar.
  - Marque lançamentos como **Gastos Fixos** para preservar o valor previsto ao quitar (ou informar o valor real na quitação quando estiver zerado).
  - Ative a **Recorrência Mensal** para que o sistema replique automaticamente os lançamentos frequentes no início de cada novo mês, ou marque **Parcelado** (informando a quantidade de parcelas) para gerar as parcelas `(1/N)` nos meses já existentes na planilha e continuar criando as próximas automaticamente na virada de cada mês até concluir.
- **Ordenação por Cadastro:** Lançamentos ordenados dos cadastros mais recentes para os mais antigos.

### 💳 Quitação e Pagamentos
- **Gestão Completa de Observações:** Ao editar um lançamento, use o ícone de **borracha** no campo de observação para limpar observações antigas ao salvar; nos **Detalhes do Lançamento**, cada observação conta com botões de **editar (lápis)** e **excluir (lixeira)** individualmente.
- **Modal Personalizado de Pagamento, Sugestão Rápida e Pagamento Parcial:** Ao quitar uma pendência, o campo de valor já traz o valor previsto (ou saldo devedor) sugerido como *placeholder* — basta clicar em **Confirmar** para quitar pelo valor sugerido ou digitar outro valor diretamente sem precisar apagar nada (aceitando `0,00` quando o valor original da despesa/fatura estiver zerado). Faturas de cartão de crédito com valor `R$ 0,00` na data de vencimento são marcadas automaticamente como **Pagas**. Caso o pagamento de uma despesa seja parcial (não zere o valor devido), o item permanece em **Pendentes** com o saldo devedor atualizado e a observação automática `Parcial (MM/YY) R$ 0,00`, saindo da lista apenas quando a diferença for zerada.
- **Ação de Reversão:** Possibilidade de reverter a quitação de qualquer lançamento e retorná-lo ao status **Pendente**.
- **Edição, Visualização e Exclusão Segura:** Visualize detalhes completos de qualquer lançamento (incluindo observações formatadas em lista), edite dados existentes (com calculadora rápida de soma/subtração no campo de valor para ajustar lançamentos sem refazer contas) ou realize exclusões de forma transparente com modal de confirmação personalizado.

### 📱 Experiência Mobile
- **Navegação Fluida e Gestos:** Barra inferior flutuante arredondada, transição suave ao trocar de tela e resumo de saldo compacto na topbar durante a rolagem da tela inicial e sempre visível em Transações e IA. O app também aceita gesto horizontal para alternar entre Principal, Transações e IA, e gesto de puxar para baixo no topo da tela para atualizar os dados da planilha.
- **Design Adaptativo para Celulares:** Layout otimizado com suporte a margens de segurança para telas com notch (`safe-area-inset`) e rolagem suave sem barras visíveis.
- **Tema Escuro e Claro:** Visual escuro por padrão com alternância rápida para o modo claro diretamente pelo botão no topo da tela.

### 🤖 Assistente de IA Financeiro (Gemini)
- **Acesso Personalizado:** A aba da IA é habilitada dinamicamente apenas para usuários com chave de API cadastrada na aba `API_Keys` da planilha.
- **Gravação por Long-Press, Player de Áudio e Reenvio:** Pressione e segure o ícone do microfone para gravar áudio em tempo real e solte para enviar comandos de voz. Os áudios enviados ficam disponíveis no próprio chat com player completo (play/pause, barra de ondas interativa, duração, velocidade 1x/1.5x/2x) e transcrição exibida logo abaixo do player. Caso alguma mensagem falhe ou seja interrompida, o chat oferece a opção **Reenviar** para reiniciar o processamento.
- **Botão Enviar / Parar Inteligente:** O botão de envio fica cinza e bloqueado quando o campo está vazio, fica azul ao digitar uma mensagem e se transforma em um botão **Parar** durante o processamento para permitir interromper a resposta da IA a qualquer momento.
- **Notificações de Conclusão:** Receba notificações no dispositivo quando a IA finalizar o processamento de ações em segundo plano.
- **Modo Tela Ativa (Wake Lock):** A tela do dispositivo permanece ativa automaticamente durante o processamento da IA para evitar interrupções.
- **Inserção e Alteração Inteligente:** Solicite a inserção de novos lançamentos (com suporte a recorrência, parcelamento, dia de fechamento e cálculo real da fatura), soma automática em faturas de cartão de crédito em aberto (inclusive colando extratos com várias linhas), registro de **pagamentos antecipados, abatimentos ou estornos** no cartão, alteração de dados ou desativação de itens através de linguagem natural.
- **Histórico Persistente com Validade de 30 Dias:** A conversa com a IA (mensagens e áudios) fica salva no dispositivo com data e hora, conta com botão **Limpar** e remove automaticamente mensagens com mais de 30 dias corridos. As respostas são exibidas de forma organizada com títulos, listas e destaques para facilitar a leitura.
- **Ações Estruturadas:** A IA executa alterações diretamente na sua planilha (inserir, atualizar, desativar) com confirmação instantânea.
- **Consultas e Dicas Financeiras:** Faça perguntas sobre seus gastos do mês, categorias com maiores despesas ou peça sugestões de economia.

### 🔐 Segurança e Nuvem
- **Login com Google e Biometria:** Autenticação direta com sua conta Google, sem necessidade de senhas adicionais. No Android, para reutilizar uma sessão salva, confirme com **digital / biometria ou credencial de bloqueio do aparelho**. Após restaurar o app em outro aparelho, entre novamente com o Google.
- **Proteção de Chaves de API:** Campo de chave de API mascarado como senha e transmissão segura via cabeçalho HTTP.
- **Dados no seu Google Sheets:** Todos os seus lançamentos ficam armazenados em uma planilha pessoal no Google Drive, dando a você controle total sobre suas finanças. Pelo menu do usuário, na opção **ID da Planilha**, cada usuário pode informar ou trocar o ID (ou link) da própria planilha.

---

## 📱 Como Usar o Aplicativo

1. **Configurar sua Planilha Modelo (Primeiro Uso):**
   - Utilize a planilha modelo [GESTÃO DE GASTOS.xlsx](EXTRAS_MD/GEST%C3%83O%20DE%20GASTOS.xlsx) disponível neste repositório.
   - Faça o upload/importação dela para o seu **Google Drive** e abra/salve no formato **Planilhas Google (Google Sheets)** (em **Arquivo > Salvar como Planilhas Google**).
   - **Ajuste a tipagem das colunas após importar para o Google Sheets** (para que datas, valores e seleções funcionem corretamente no app e nos gráficos):
     - **Aba `Base_Dados`:**
       - **Ano (`C`)**: Número
       - **Vencimento (`D`)** e **Data_Pagamento (`N`)**: Data (`DD/MM/AAAA`)
       - **Tipo (`E`)**, **Categoria (`F`)** e **Status (`K`)**: Menu suspenso (ex.: `Entrada`/`Saída` em Tipo; `Pendente`/`Pago`/`Recebido`/`Isento`/`Cancelado` em Status)
       - **Valor_Original (`H`)** (e colunas de valor **I** / **J**): Número / Moeda (`R$`)
       - **Fixo (`M`)**, **Recorrencia (`O`)** e **Ativo (`P`)**: Caixa de seleção
     - **Aba `Extrato_Cartao`:**
       - **Data (`C`)**: Data (`DD/MM/AAAA`)
       - **Qtd_Recorrencia (`G`)**: Número
       - **Recorrente (`F`)** e **Ativo (`I`)**: Caixa de seleção
   - Copie o **ID** ou o **link completo** da sua planilha no navegador.
   - No aplicativo, abra o menu do usuário (no topo, junto ao seu e-mail), clique em **ID da Planilha**, cole o ID ou link e clique em **Validar e Salvar**.
2. **Acessar o App:** Acesse pela versão web ([inteligencia-de-bolso.web.app](https://inteligencia-de-bolso.web.app/)) ou abra o aplicativo Android e clique em **Entrar com Google** (ou **Desbloquear com Digital**, se já houver sessão ativa no Android).
3. **Navegar pelas Abas:**
   - **Principal:** Visualize o saldo (toque no ícone do olho para mostrar ou ocultar valores), a **Análise do Assistente IA** dos últimos 12 meses e os gráficos do período. Puxe a tela para baixo no topo para atualizar os dados.
   - **Transações:** Consulte seus lançamentos divididos entre Pendentes e Pagos/Recebidos, filtre por tipo (Receita/Despesa), toque em um cartão para abrir o extrato detalhado e gerencie o status das contas.
   - **Novo Lançamento (+):** Cadastre novas entradas ou saídas preenchendo valor, categoria, data, opções de gasto fixo/recorrência e observações.
   - **IA:** Disponível após cadastrar sua chave de API pelo menu do usuário; envie comandos em texto ou segure o botão de microfone para falar.
4. **Quitar um Lançamento:** Na aba Transações, clique em **Pagar** (para despesas) ou **Registrar** (para receitas), confirme a data e o valor final (integral ou parcial) e salve.
