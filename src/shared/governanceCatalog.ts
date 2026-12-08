import type { BusinessRuleDef, FunctionalRequirementDef } from './types';

export const BUSINESS_RULES_CATALOG: BusinessRuleDef[] = [
  {
    code: 'RN01',
    title: 'Priorização FEFO na Saída de Materiais',
    description:
      'Toda baixa por kit ou procedimento seleciona automaticamente os lotes disponíveis com menor data de validade (First Expired, First Out).',
    condition: 'Baixa de estoque com múltiplos lotes válidos e liberados para o mesmo insumo.',
    expectedBehavior:
      'Consumir integralmente o lote válido mais próximo do vencimento antes de alocar lotes posteriores.',
    relatedFeatures: ['RF03', 'Baixa por Kits', 'Estoque & Lotes'],
  },
  {
    code: 'RN02',
    title: 'Bloqueio Estrito de Materiais Vencidos (E02)',
    description:
      'Lotes com dias restantes ≤ 0 são classificados como Vencido e ficam impedidos de consumo, reintegração ou entrada operacional.',
    condition: 'Lote com validade menor ou igual à data atual durante baixa, devolução ou entrada.',
    expectedBehavior:
      'Bloquear a operação com código E02_ITEM_VENCIDO, impedir baixa negativa/insegura e orientar descarte sanitário.',
    relatedFeatures: ['RF03', 'RF04', 'RF06', 'Quarentena'],
  },
  {
    code: 'RN03',
    title: 'Bloqueio por Estoque Válido Insuficiente (E01)',
    description:
      'Nenhuma baixa pode ser concluída se a soma dos lotes disponíveis e liberados for menor que a quantidade solicitada.',
    condition: 'Quantidade solicitada maior que o saldo disponível (excluindo vencidos, bloqueados e em quarentena).',
    expectedBehavior:
      'Bloquear conclusão com código E01_ESTOQUE_INSUFICIENTE e impedir saldo negativo.',
    relatedFeatures: ['RF03', 'RF13'],
  },
  {
    code: 'RN04',
    title: 'Substituição Autorizada de Materiais no Kit (E03)',
    description:
      'Alterações pontuais de item ou quantidade no kit só são aceitas quando o substituto é compatível/autorizado e possui justificativa obrigatória.',
    condition: 'Operador solicita substituição ou item extra durante a baixa de um kit de procedimento.',
    expectedBehavior:
      'Validar compatibilidade, exigir justificativa descritiva (≥ 5 caracteres) e registrar item original vs substituto na auditoria.',
    relatedFeatures: ['RF03', 'Auditoria'],
  },
  {
    code: 'RN05',
    title: 'Controle de Recebimento, Divergência e Conferência Pendente',
    description:
      'Entradas com divergência de quantidade, avaria, ausência de identificação ou conferência pendente permanecem bloqueadas até validação formal.',
    condition: 'Recebimento registrado com condição divergente/danificada/sem lote ou marcado para conferência.',
    expectedBehavior:
      'Manter lote com status pendente_conferencia ou bloqueado fora do saldo FEFO disponível até aprovação de conferência.',
    relatedFeatures: ['RF02', 'Entrada de Estoque'],
  },
  {
    code: 'RN06',
    title: 'Classificação Mutuamente Exclusiva de Validade',
    description:
      'Todo lote ativo é classificado em exatamente uma faixa sem sobreposição: Normal (> 30d), Atenção (8–30d), Crítico (1–7d) ou Vencido (≤ 0d).',
    condition: 'Cálculo automático da diferença de dias entre data de validade e data de referência.',
    expectedBehavior:
      'Aplicar faixas configuráveis com criticalDays < warningDays garantido no servidor e exibição clara de dias restantes.',
    relatedFeatures: ['RF04', 'Dashboard', 'Estoque & Lotes'],
  },
  {
    code: 'RN07',
    title: 'Segregação de Devoluções e Avaliação Obrigatória (RN24)',
    description:
      'Sobras devolvidas nunca retornam automaticamente ao estoque disponível; passam por avaliação sanitária com estados explícitos.',
    condition: 'Registro de devolução de sobra após atendimento ou utilização de kit.',
    expectedBehavior:
      'Criar registro em pendente_avaliacao (ou em_quarentena/bloqueado) e atualizar saldo disponível apenas após aprovação explícita.',
    relatedFeatures: ['RF05', 'Devoluções & Quarentena'],
  },
  {
    code: 'RN08',
    title: 'Bloqueio de Lotes em Quarentena, Pendentes ou Bloqueados (E04)',
    description:
      'Lotes com status em_quarentena, bloqueado ou pendente_conferencia ficam invisíveis para consumo clínico FEFO.',
    condition: 'Tentativa de baixa de estoque quando o saldo restante está restrito por status sanitário ou conferência.',
    expectedBehavior:
      'Ignorar lotes restritos na alocação e retornar erro E04_ITEM_BLOQUEADO indicando o impedimento.',
    relatedFeatures: ['RF02', 'RF03', 'RF05'],
  },
  {
    code: 'RN09',
    title: 'Alçada Financeira para Aprovação de Compras (RN13)',
    description:
      'Cotações cujo valor total ultrapasse o limite configurado (padrão R$ 1.000,00) exigem aprovação formal do Gestor.',
    condition: 'Criação ou seleção de proposta em cotação com valor total superior ao parâmetro approvalThreshold.',
    expectedBehavior:
      'Encaminhar para aguardando_aprovacao e bloquear geração de pedido sem decisão do Gestor.',
    relatedFeatures: ['RF09', 'Cotações'],
  },
  {
    code: 'RN10',
    title: 'SLA e Organização Comparativa de Cotações (RN23)',
    description:
      'Cotações possuem prazo configurável (padrão 48h), registro de validade de proposta, custos adicionais e justificativa quando não se escolhe o menor preço.',
    condition: 'Registro e decisão de propostas de fornecedores lado a lado.',
    expectedBehavior:
      'Destacar menor custo total, menor prazo de entrega e propostas expiradas, permitindo escolha justificada pelo Gestor.',
    relatedFeatures: ['RF09', 'Cotações'],
  },
  {
    code: 'RN11',
    title: 'Previsão Inteligente com Transparência Estatística e Aprovação Humana',
    description:
      'Sugestões de compra analisam histórico, frequência, tendência, estoque mínimo, demanda de kits e lead time, sem compra automática.',
    condition: 'Menos de 3 dias de histórico marca confiança insuficiente; ≥ 3 dias usa consumo real ponderado.',
    expectedBehavior:
      'Exibir confiança e justificativa clara, permitindo ao Gestor editar quantidade, aprovar, rejeitar ou converter em cotação.',
    relatedFeatures: ['RF08', 'Previsão de Compras'],
  },
  {
    code: 'RN12',
    title: 'Inventário Auditado e Aprovação de Divergências (RN25)',
    description:
      'Divergências físicas entre saldo do sistema e contagem exigem justificativa obrigatória e aprovação gerencial antes de alterar o estoque.',
    condition: 'Contagem física submetida com diferença positiva ou negativa frente ao sistema.',
    expectedBehavior:
      'Reter ajustes em aguardando_aprovacao sem alteração silenciosa; aplicar saldo apenas após aprovação do Gestor.',
    relatedFeatures: ['RF07', 'Inventário'],
  },
  {
    code: 'RN13',
    title: 'Alçada de Governança e Segregação RBAC',
    description:
      'Perfis Operação, Gestor e Manutenção possuem permissões estritas de execução clínica, decisão financeira/sanitária e administração.',
    condition: 'Acesso a endpoints protegidos e visibilidade de valores comerciais ou configurações.',
    expectedBehavior:
      'Restringir cotações financeiras e logs administrativos do perfil Operação e validar permissões no backend.',
    relatedFeatures: ['RF01', 'RF11', 'RF12'],
  },
  {
    code: 'RN14',
    title: 'Integridade, Imutabilidade e Rastreabilidade de Movimentações',
    description:
      'Toda entrada, baixa, devolução, ajuste ou descarte grava saldo anterior, saldo posterior, responsável, origem e carimbo temporal.',
    condition: 'Qualquer operação que altere ou restrinja lotes de estoque.',
    expectedBehavior:
      'Gerar registro permanente em movimentações e trilha de auditoria filtrável por material, lote, usuário, período e tipo.',
    relatedFeatures: ['RF10', 'Auditoria'],
  },
  {
    code: 'RN15',
    title: 'Idempotência e Segurança na Sincronização Offline (RF13)',
    description:
      'Operações registradas offline recebem identificador único (clientOperationId) e passam por validação integral no servidor ao reconectar.',
    condition: 'Envio em lote de operações offline com risco de reenvio duplicado ou estoque alterado concorrentemente.',
    expectedBehavior:
      'Impedir duplicidade por clientOperationId, rejeitar conflitos que gerariam saldo negativo/uso vencido e manter fila para revisão.',
    relatedFeatures: ['RF13', 'Sincronização Offline'],
  },
  {
    code: 'RN16',
    title: 'Isolamento Multi-Clínica por Chave de Acesso',
    description:
      'Cada clínica cadastrada possui espaço de dados isolado, chave de acesso própria e catálogo/kits independentes.',
    condition: 'Cadastro de nova clínica avaliadora ou autenticação por identificador de clínica.',
    expectedBehavior:
      'Criar arquivo de clínica isolado com chave hash scrypt, sem vazamento de dados entre clínicas.',
    relatedFeatures: ['RF14', 'Onboarding Multi-Clínica'],
  },
];

export const FUNCTIONAL_REQUIREMENTS_CATALOG: FunctionalRequirementDef[] = [
  {
    code: 'RF01',
    title: 'Autenticação RBAC e Gestão de Perfis',
    category: 'Acesso & Segurança',
    description:
      'Permitir autenticação segura para Operação, Gestor e Manutenção com bloqueio de rotas por perfil.',
    status: 'implementado',
    relatedRules: ['RN13', 'RN16'],
  },
  {
    code: 'RF02',
    title: 'Entrada de Estoque com Conferência e Divergências',
    category: 'Operação Clínica',
    description:
      'Registrar recebimentos com fornecedor, nota fiscal, quantidade solicitada vs recebida, avarias, lote bloqueado/pendente e validação.',
    status: 'implementado',
    relatedRules: ['RN02', 'RN05', 'RN08', 'RN14'],
  },
  {
    code: 'RF03',
    title: 'Baixa por Kits e Procedimentos com FEFO e Exceções E01–E04',
    category: 'Operação Clínica',
    description:
      'Exibir insumos previstos e disponíveis, priorizar lotes válidos próximos ao vencimento, vincular procedimento e impedir baixas inseguras.',
    status: 'implementado',
    relatedRules: ['RN01', 'RN02', 'RN03', 'RN04', 'RN08', 'RN14'],
  },
  {
    code: 'RF04',
    title: 'Controle de Lotes e Classificação de Validade',
    category: 'Controle Sanitário',
    description:
      'Calcular dias restantes automaticamente em faixas mutuamente exclusivas (Normal, Atenção, Crítico, Vencido) com filtros e inspeção por lote.',
    status: 'implementado',
    relatedRules: ['RN02', 'RN06'],
  },
  {
    code: 'RF05',
    title: 'Devolução de Sobras e Gestão de Quarentena',
    category: 'Controle Sanitário',
    description:
      'Registrar sobras em avaliação sem retorno automático, mantendo estados pendente, aprovado, bloqueado, quarentena e rejeitado.',
    status: 'implementado',
    relatedRules: ['RN07', 'RN08', 'RN14'],
  },
  {
    code: 'RF06',
    title: 'Registro Obrigatório de Perdas e Descartes',
    category: 'Controle Sanitário',
    description:
      'Registrar descartes por vencimento, dano físico ou contaminação com justificativa e atualização rastreada.',
    status: 'implementado',
    relatedRules: ['RN02', 'RN14'],
  },
  {
    code: 'RF07',
    title: 'Inventário Físico por Local/Categoria e Aprovação de Ajustes',
    category: 'Governança & Auditoria',
    description:
      'Comparar contagem física com saldo sistêmico, registrar itens não cadastrados e aplicar ajustes somente após aprovação gerencial.',
    status: 'implementado',
    relatedRules: ['RN12', 'RN14'],
  },
  {
    code: 'RF08',
    title: 'Previsão Inteligente de Compras com Aprovação Humana',
    category: 'Inteligência de Compras',
    description:
      'Analisar consumo histórico, frequência, tendência, demanda de kits e lead time, permitindo aprovar, ajustar ou converter em cotação.',
    status: 'implementado',
    relatedRules: ['RN11'],
  },
  {
    code: 'RF09',
    title: 'Cotações Lado a Lado e Alçada Financeira',
    category: 'Inteligência de Compras',
    description:
      'Comparar propostas de fornecedores (preço, frete/custos, prazo, validade da cotação e pagamento) com justificativa de escolha e alçada.',
    status: 'implementado',
    relatedRules: ['RN09', 'RN10'],
  },
  {
    code: 'RF10',
    title: 'Trilha de Auditoria e Histórico Filtrável de Movimentações',
    category: 'Governança & Auditoria',
    description:
      'Consultar movimentações com saldo anterior/posterior e filtros por insumo, lote, usuário, período e tipo de operação.',
    status: 'implementado',
    relatedRules: ['RN14'],
  },
  {
    code: 'RF11',
    title: 'Painel Executivo e Alertas Operacionais em Tempo Real',
    category: 'Gestão Estratégica',
    description:
      'Exibir KPIs financeiros, risco de ruptura, lotes críticos/vencidos, pendências de devolução, recebimento, inventário e sincronização.',
    status: 'implementado',
    relatedRules: ['RN06', 'RN11', 'RN13'],
  },
  {
    code: 'RF12',
    title: 'Administração de Catálogo, Kits, Locais, Fornecedores e CSV',
    category: 'Administração',
    description:
      'Cadastrar insumos, kits de procedimento, locais, fornecedores e importar lotes em massa via CSV com validação linha a linha.',
    status: 'implementado',
    relatedRules: ['RN13'],
  },
  {
    code: 'RF13',
    title: 'Operação Offline e Sincronização Confiável com Idempotência',
    category: 'Resiliência Operacional',
    description:
      'Enfileirar baixas, devoluções e contagens offline com ID único, impedir duplicidade ao reconectar e destacar conflitos para revisão.',
    status: 'implementado',
    relatedRules: ['RN15'],
  },
  {
    code: 'RF14',
    title: 'Onboarding Multi-Clínica por Nova Chave de Acesso',
    category: 'Expansão & Avaliação',
    description:
      'Permitir que clínicas avaliadoras criem sua própria chave de acesso, cadastrem unidade, catálogo e kits em ambiente isolado.',
    status: 'implementado',
    relatedRules: ['RN16'],
  },
];
