# Gestão de Gastos 💰

**Gestão de Gastos** é um aplicativo mobile simples, moderno e eficiente para controle de finanças pessoais. Desenvolvido para facilitar o acompanhamento de receitas, despesas, gastos fixos e planejamentos mensais, o app sincroniza suas informações de forma segura na nuvem através do Google Sheets.

---

## 🌟 Principais Funcionalidades

### 📊 Painel Financeiro (Dashboard)
- **Perfil e Menu do Usuário:** Nome do usuário exibido no topo com avatar clicável contendo menu dropdown para incluir chave de API da IA, acessar a tela **Sobre** (com dados da conta logada, portfólio, GitHub, LinkedIn, e-mail de contato e copyright) e realizar logout rápido.
- **Botão Flutuante de Ação (FAB):** Adicione novos lançamentos a qualquer momento através do botão flutuante `+` fixado no canto inferior direito.
- **Visão Geral Instantânea:** Acompanhe o saldo real do período considerando apenas as entradas e despesas já realizadas (itens pendentes não alteram o saldo até serem pagos ou recebidos).
- **Gráficos Interativos:**
  - **Indicador de Economia:** Gráfico em anel exibindo a porcentagem de renda poupada no mês.
  - **Top Despesas por Categoria:** Visualização clara das 6 categorias com maiores gastos.
  - **Receitas vs. Despesas por Período:** Comparativo de entradas e saídas ao longo do tempo.
- **Modo Privacidade (Olhinho):** Oculte ou exiba os valores numéricos a qualquer momento com um único toque, garantindo privacidade em locais públicos.
- **Filtro por Período:** Seleção fácil de navegação agrupada por ano e mês ou visualização de todos os períodos.

### 📝 Controle de Lançamentos
- **Organização por Status:** Divisão clara entre transações **Pendentes** e **Pagos / Recebidos**, com seções recolhíveis para simplificar a visualização.
- **Categorização Personalizada:** Seleção de categorias frequentes dos últimos meses ou criação instantânea de novas categorias.
- **Controle Acumulado e Extrato de Cartão de Crédito:** Ao registrar um gasto no cartão de crédito pela IA, você pode vincular a uma fatura pendente ou criar um novo cartão. Cada compra é salva como um **item filho** no extrato do cartão (com data, descrição e valor), mantendo o total do cartão atualizado automaticamente e deixando as observações limpas. Ao clicar no card do cartão, é possível visualizar o extrato completo e adicionar, editar ou excluir compras individuais.
- **Gastos Fixos e Recorrência Automática:**
  - Marque lançamentos como **Gastos Fixos** para preservar o valor previsto ao quitar.
  - Ative a **Recorrência Mensal** para que o sistema replique automaticamente os lançamentos frequentes no início de cada novo mês.
- **Ordenação por Cadastro:** Lançamentos ordenados dos cadastros mais recentes para os mais antigos.

### 💳 Quitação e Pagamentos
- **Modal Personalizado de Pagamento e Pagamento Parcial:** Ao quitar uma pendência, informe a data real do pagamento/recebimento e o valor pago. Caso o pagamento de uma despesa seja parcial (não zere o valor devido), o item permanece em **Pendentes** com o saldo devedor atualizado e a observação automática `Parcial (MM/YY) R$ 0,00`, saindo da lista apenas quando a diferença for zerada.
- **Ação de Reversão:** Possibilidade de reverter a quitação de qualquer lançamento e retorná-lo ao status **Pendente**.
- **Edição, Visualização e Exclusão Segura:** Visualize detalhes completos de qualquer lançamento (incluindo observações formatadas em lista), edite dados existentes ou realize exclusões de forma transparente com modal de confirmação personalizado.

### 📱 Experiência Mobile
- **Navegação Fluida e Gestos:** Barra inferior com indicador animado que desliza entre as abas selecionadas, transição suave ao trocar de tela, gesto horizontal para alternar entre Principal, Transações e IA, e gesto de puxar para baixo no topo da tela para atualizar os dados da planilha.
- **Design Adaptativo para Celulares:** Layout otimizado com suporte a margens de segurança para telas com notch (`safe-area-inset`) e rolagem suave sem barras visíveis.
- **Tema Escuro e Claro:** Visual escuro por padrão com alternância rápida para o modo claro diretamente pelo botão no topo da tela.

### 🤖 Assistente de IA Financeiro (Gemini)
- **Acesso Personalizado:** A aba da IA é habilitada dinamicamente apenas para usuários com chave de API cadastrada na aba `API_Keys` da planilha.
- **Gravação por Long-Press (Toque Longo):** Pressione e segure o ícone do microfone para gravar áudio em tempo real e solte para enviar comandos de voz diretamente para a IA multimodal.
- **Notificações de Conclusão:** Receba notificações no dispositivo quando a IA finalizar o processamento de ações em segundo plano.
- **Modo Tela Ativa (Wake Lock):** A tela do dispositivo permanece ativa automaticamente durante o processamento da IA para evitar interrupções.
- **Inserção e Alteração Inteligente:** Solicite a inserção de novos lançamentos (com suporte a recorrência, parcelamento, dia de fechamento e cálculo real da fatura), soma automática em faturas de cartão de crédito em aberto (informando o cartão e o que foi comprado), alteração de dados ou desativação de itens através de linguagem natural.
- **Ações Estruturadas:** A IA executa alterações diretamente na sua planilha (inserir, atualizar, desativar) com confirmação instantânea.
- **Consultas e Dicas Financeiras:** Faça perguntas sobre seus gastos do mês, categorias com maiores despesas ou peça sugestões de economia.

### 🔐 Segurança e Nuvem
- **Login com Google:** Autenticação direta com sua conta Google, sem necessidade de senhas adicionais.
- **Proteção de Chaves de API:** Campo de chave de API mascarado como senha e transmissão segura via cabeçalhos HTTP (`x-goog-api-key`).
- **Dados no seu Google Sheets:** Todos os seus lançamentos ficam armazenados em uma planilha pessoal no Google Drive, dando a você controle total sobre suas finanças.

---

## 📱 Como Usar o Aplicativo

1. **Acessar o App:** Abra o aplicativo e clique no botão **Entrar com o Google** para se autenticar.
2. **Navegar pelas Abas:**
   - **Dashboard:** Visualize resumos, porcentagens de economia e gráficos do mês.
   - **Transações:** Consulte seus lançamentos divididos entre Pendentes e Pagos/Recebidos, filtre por tipo (Receita/Despesa) e gerencie o status das contas.
   - **Novo Lançamento (+):** Cadastre novas entradas ou saídas preenchendo valor, categoria, data e observações.
3. **Quitar um Lançamento:** Na aba Transações, clique em **Pagar** (para despesas) ou **Registrar** (para receitas), confirme a data e valor final e salve.
