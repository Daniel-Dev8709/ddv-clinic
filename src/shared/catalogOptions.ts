export interface CatalogOption {
  value: string;
  label: string;
  group: string;
  description?: string;
  keywords?: string[];
}

export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterCatalogOptions(
  options: CatalogOption[],
  query: string,
  activeGroup: string,
): CatalogOption[] {
  const normalizedQuery = normalizeSearchText(query);

  return options.filter((opt) => {
    if (activeGroup !== 'Todas' && opt.group !== activeGroup) {
      return false;
    }
    if (!normalizedQuery) return true;

    const haystack = [
      opt.value,
      opt.label,
      opt.group,
      opt.description || '',
      ...(opt.keywords || []),
    ]
      .map(normalizeSearchText)
      .join(' ');

    return normalizedQuery.split(/\s+/).every((token) => haystack.includes(token));
  });
}

export const SUPPLY_UNIT_OPTIONS: CatalogOption[] = [
  // Contagem e Embalagens
  {
    value: 'un',
    label: 'Unidade',
    group: 'Contagem',
    description: 'Contagem individual por item',
    keywords: ['und', 'unid', 'unit', 'peca', '1x', 'avulso'],
  },
  {
    value: 'par',
    label: 'Par',
    group: 'Contagem',
    description: 'Luvas, propés e itens em dupla',
    keywords: ['pares', 'luva', 'prope', 'dupla'],
  },
  {
    value: 'caixa',
    label: 'Caixa',
    group: 'Contagem',
    description: 'Embalagem fechada com múltiplas unidades',
    keywords: ['cx', 'box', 'dispensador', 'cartucho'],
  },
  {
    value: 'pct',
    label: 'Pacote',
    group: 'Contagem',
    description: 'Pacote fechado de gazes, compressas ou máscaras',
    keywords: ['pacote', 'pack', 'pk', 'fardo'],
  },
  {
    value: 'kit',
    label: 'Kit',
    group: 'Contagem',
    description: 'Conjunto pronto para procedimento',
    keywords: ['conjunto', 'set', 'procedimento', 'combo'],
  },
  {
    value: 'cj',
    label: 'Conjunto',
    group: 'Contagem',
    description: 'Agrupamento de peças ou instrumentais',
    keywords: ['jogo', 'set', 'kit'],
  },
  {
    value: 'blister',
    label: 'Blister',
    group: 'Contagem',
    description: 'Cartela selada de comprimidos ou lâminas',
    keywords: ['bl', 'cartela', 'strip'],
  },
  {
    value: 'cartela',
    label: 'Cartela',
    group: 'Contagem',
    description: 'Cartela de medicamentos ou adesivos',
    keywords: ['ct', 'blister', 'folha'],
  },
  {
    value: 'display',
    label: 'Display',
    group: 'Contagem',
    description: 'Caixa expositora com vários packs',
    keywords: ['dp', 'expositor'],
  },
  {
    value: 'fardo',
    label: 'Fardo',
    group: 'Contagem',
    description: 'Embalagem coletiva de atacado',
    keywords: ['fd', 'master', 'volume'],
  },
  {
    value: 'dz',
    label: 'Dúzia',
    group: 'Contagem',
    description: 'Lote de 12 unidades',
    keywords: ['duzia', '12'],
  },
  {
    value: 'cento',
    label: 'Cento',
    group: 'Contagem',
    description: 'Lote de 100 unidades',
    keywords: ['ct', '100', 'cem'],
  },
  {
    value: 'milheiro',
    label: 'Milheiro',
    group: 'Contagem',
    description: 'Lote de 1.000 unidades',
    keywords: ['mil', '1000'],
  },
  {
    value: 'pc',
    label: 'Peça',
    group: 'Contagem',
    description: 'Instrumentos, conexões e acessórios',
    keywords: ['peca', 'pç', 'instrumental', 'acessorio'],
  },
  {
    value: 'jogo',
    label: 'Jogo',
    group: 'Contagem',
    description: 'Kit completo de brocas ou pontas',
    keywords: ['jg', 'broca', 'conjunto'],
  },

  // Frascos, Ampolas e Injetáveis
  {
    value: 'frasco',
    label: 'Frasco',
    group: 'Recipientes',
    description: 'Soluções, toxinas, antissépticos e soros',
    keywords: ['fr', 'vidro', 'almotolia', 'vial'],
  },
  {
    value: 'amp',
    label: 'Ampola',
    group: 'Recipientes',
    description: 'Dose injetável lacrada em vidro ou plástico',
    keywords: ['ampola', 'injetavel', 'flaconete'],
  },
  {
    value: 'fa',
    label: 'Frasco-Ampola',
    group: 'Recipientes',
    description: 'Liofilizados, antibióticos e toxinas',
    keywords: ['frasco ampola', 'vial', 'f/a', 'botox'],
  },
  {
    value: 'seringa',
    label: 'Seringa',
    group: 'Recipientes',
    description: 'Seringa preenchida (ácido hialurônico, resina)',
    keywords: ['ser', 'srg', 'preenchedor', 'carpule'],
  },
  {
    value: 'tubete',
    label: 'Tubete',
    group: 'Recipientes',
    description: 'Anestésico odontológico / carpule',
    keywords: ['tb', 'carpule', 'anestesico', 'odonto'],
  },
  {
    value: 'bisnaga',
    label: 'Bisnaga',
    group: 'Recipientes',
    description: 'Pomadas, géis e anestésicos tópicos',
    keywords: ['bg', 'pomada', 'creme', 'gel'],
  },
  {
    value: 'tubo',
    label: 'Tubo',
    group: 'Recipientes',
    description: 'Tubos de coleta a vácuo ou pastas',
    keywords: ['tb', 'coleta', 'ensaio', 'sangue'],
  },
  {
    value: 'pote',
    label: 'Pote',
    group: 'Recipientes',
    description: 'Cremes, máscaras, algodão ou pós',
    keywords: ['pt', 'creme', 'alginato', 'gesso'],
  },
  {
    value: 'env',
    label: 'Envelope',
    group: 'Recipientes',
    description: 'Fios de sutura, pós ou grau cirúrgico',
    keywords: ['envelope', 'sutura', 'grau cirurgico', 'sache'],
  },
  {
    value: 'sache',
    label: 'Sachê',
    group: 'Recipientes',
    description: 'Dose única de gel, swab ou solução',
    keywords: ['sachê', 'sch', 'envelope', 'swab'],
  },
  {
    value: 'flaconete',
    label: 'Flaconete',
    group: 'Recipientes',
    description: 'Pequeno frasco monodose',
    keywords: ['fl', 'monodose', 'soro', 'colirio'],
  },
  {
    value: 'caneta',
    label: 'Caneta',
    group: 'Recipientes',
    description: 'Caneta aplicadora ou dermográfica',
    keywords: ['pen', 'insulina', 'aplicador', 'marcador'],
  },
  {
    value: 'refil',
    label: 'Refil',
    group: 'Recipientes',
    description: 'Recarga de sabonete, álcool ou cartucho',
    keywords: ['rf', 'cartucho', 'recarga', 'dispenser'],
  },
  {
    value: 'spray',
    label: 'Spray / Aerossol',
    group: 'Recipientes',
    description: 'Frasco borrifador ou pressurizado',
    keywords: ['aerossol', 'borrifador', 'jato'],
  },
  {
    value: 'bolsa',
    label: 'Bolsa / Bag',
    group: 'Recipientes',
    description: 'Soro parenteral, sangue ou nutrição',
    keywords: ['bag', 'bs', 'soro', 'sistema fechado'],
  },
  {
    value: 'galao',
    label: 'Galão',
    group: 'Recipientes',
    description: 'Recipiente grande (5L, 10L) de saneantes',
    keywords: ['gl', 'galão', '5l', 'desinfetante', 'gel'],
  },
  {
    value: 'bombona',
    label: 'Bombona',
    group: 'Recipientes',
    description: 'Recipiente industrial (20L+) de limpeza',
    keywords: ['bb', 'container', '20l', '50l'],
  },

  // Doses e Formas Farmacêuticas
  {
    value: 'cp',
    label: 'Comprimido',
    group: 'Doses',
    description: 'Medicação sólida oral por unidade',
    keywords: ['comp', 'comprimido', 'tablet', 'pilula'],
  },
  {
    value: 'cap',
    label: 'Cápsula',
    group: 'Doses',
    description: 'Cápsula gelatinosa ou manipulada',
    keywords: ['caps', 'capsula'],
  },
  {
    value: 'drg',
    label: 'Drágea',
    group: 'Doses',
    description: 'Comprimido revestido',
    keywords: ['dragea', 'revestido'],
  },
  {
    value: 'dose',
    label: 'Dose',
    group: 'Doses',
    description: 'Aplicação padronizada (vacina, toxina)',
    keywords: ['ds', 'aplicacao', 'vacina'],
  },
  {
    value: 'ui',
    label: 'UI (Unid. Internacional)',
    group: 'Doses',
    description: 'Toxina botulínica, insulina e vitaminas',
    keywords: ['unidade internacional', 'botox', 'toxina', 'insulina'],
  },
  {
    value: 'gota',
    label: 'Gota',
    group: 'Doses',
    description: 'Colírios e soluções orais fracionadas',
    keywords: ['gt', 'gts', 'colirio'],
  },
  {
    value: 'sup',
    label: 'Supositório',
    group: 'Doses',
    description: 'Uso retal unitário',
    keywords: ['supositorio'],
  },
  {
    value: 'ovulo',
    label: 'Óvulo',
    group: 'Doses',
    description: 'Uso ginecológico unitário',
    keywords: ['ov', 'ginecologia'],
  },
  {
    value: 'adesivo',
    label: 'Adesivo / Patch',
    group: 'Doses',
    description: 'Adesivo transdérmico ou curativo',
    keywords: ['patch', 'transdermico', 'band-aid'],
  },
  {
    value: 'pastilha',
    label: 'Pastilha',
    group: 'Doses',
    description: 'Pastilha oral ou de desinfecção',
    keywords: ['past', 'cloro', 'efervescente'],
  },

  // Volume e Líquidos
  {
    value: 'ml',
    label: 'Mililitro',
    group: 'Volume',
    description: 'Líquidos, injetáveis e reagentes',
    keywords: ['mililitro', 'cc', 'cm3', 'liquido'],
  },
  {
    value: 'l',
    label: 'Litro',
    group: 'Volume',
    description: 'Álcool, desinfetantes, água destilada',
    keywords: ['lt', 'litro', 'litros', '1000ml'],
  },
  {
    value: 'ul',
    label: 'Microlitro (µL)',
    group: 'Volume',
    description: 'Pipetagem laboratorial de precisão',
    keywords: ['microlitro', 'lab', 'pipeta'],
  },
  {
    value: 'dl',
    label: 'Decilitro',
    group: 'Volume',
    description: '100 mililitros',
    keywords: ['decilitro'],
  },
  {
    value: 'cl',
    label: 'Centilitro',
    group: 'Volume',
    description: '10 mililitros',
    keywords: ['centilitro'],
  },
  {
    value: 'cc',
    label: 'Centímetro Cúbico (cc)',
    group: 'Volume',
    description: 'Equivalente a 1 mL em seringas',
    keywords: ['cm3', 'ml', 'seringa'],
  },

  // Peso e Massa
  {
    value: 'mg',
    label: 'Miligrama',
    group: 'Peso',
    description: 'Princípios ativos e medicamentos',
    keywords: ['miligrama', 'massa'],
  },
  {
    value: 'g',
    label: 'Grama',
    group: 'Peso',
    description: 'Pós, resinas, pomadas e algodão',
    keywords: ['gr', 'grama', 'gramas'],
  },
  {
    value: 'kg',
    label: 'Quilograma',
    group: 'Peso',
    description: 'Gesso, alginato, insumos a granel',
    keywords: ['kilo', 'quilo', 'quilograma', '1000g'],
  },
  {
    value: 'mcg',
    label: 'Micrograma (µg)',
    group: 'Peso',
    description: 'Microdoses farmacológicas',
    keywords: ['micrograma', 'ug'],
  },

  // Comprimento, Rolos e Superfície
  {
    value: 'rolo',
    label: 'Rolo',
    group: 'Rolos e Área',
    description: 'Esparadrapo, atadura, papel grau cirúrgico',
    keywords: ['rl', 'bobina', 'fita', 'atadura', 'micropore', 'lencol'],
  },
  {
    value: 'bobina',
    label: 'Bobina',
    group: 'Rolos e Área',
    description: 'Papel lençol, grau cirúrgico ou térmico',
    keywords: ['bb', 'rolo', 'autoclave', 'termico'],
  },
  {
    value: 'folha',
    label: 'Folha',
    group: 'Rolos e Área',
    description: 'Papel toalha, campo ou folha de raio-X',
    keywords: ['fl', 'fls', 'papel', 'campo'],
  },
  {
    value: 'tira',
    label: 'Tira / Fita',
    group: 'Rolos e Área',
    description: 'Fita reagente de glicemia, pH ou autoclave',
    keywords: ['fita', 'reagente', 'glicemia', 'indicador'],
  },
  {
    value: 'lamina',
    label: 'Lâmina',
    group: 'Rolos e Área',
    description: 'Bisturi, microscopia ou lixa',
    keywords: ['lam', 'bisturi', 'vidro', 'microscopio'],
  },
  {
    value: 'disco',
    label: 'Disco',
    group: 'Rolos e Área',
    description: 'Discos de polimento, algodão ou antibiograma',
    keywords: ['dsc', 'polimento', 'soflex', 'odonto'],
  },
  {
    value: 'placa',
    label: 'Placa',
    group: 'Rolos e Área',
    description: 'Hidrocoloide, placa de Petri ou bisturi elétrico',
    keywords: ['pl', 'hidrocoloide', 'petri', 'curativo'],
  },
  {
    value: 'compressa',
    label: 'Compressa',
    group: 'Rolos e Área',
    description: 'Gaze ou compressa cirúrgica',
    keywords: ['gaze', 'campo operatorio'],
  },
  {
    value: 'm',
    label: 'Metro',
    group: 'Rolos e Área',
    description: 'Mangueiras, tubos, fios e tecidos',
    keywords: ['mt', 'metro', 'metros'],
  },
  {
    value: 'cm',
    label: 'Centímetro',
    group: 'Rolos e Área',
    description: 'Medidas lineares menores',
    keywords: ['centimetro'],
  },
  {
    value: 'mm',
    label: 'Milímetro',
    group: 'Rolos e Área',
    description: 'Medidas lineares de precisão',
    keywords: ['milimetro'],
  },
  {
    value: 'm2',
    label: 'Metro Quadrado (m²)',
    group: 'Rolos e Área',
    description: 'Campos, revestimentos e mantas',
    keywords: ['area', 'quadrado'],
  },

  // Gases e Serviços
  {
    value: 'cil',
    label: 'Cilindro',
    group: 'Outros',
    description: 'Oxigênio, óxido nitroso ou CO₂',
    keywords: ['cilindro', 'bala', 'oxigenio', 'gas', 'o2'],
  },
  {
    value: 'm3',
    label: 'Metro Cúbico (m³)',
    group: 'Outros',
    description: 'Volume de gases medicinais',
    keywords: ['gas', 'oxigenio', 'cubico'],
  },
  {
    value: 'teste',
    label: 'Teste / Reação',
    group: 'Outros',
    description: 'Testes rápidos e reagentes diagnósticos',
    keywords: ['reacao', 'exame', 'diagnostico', 'covid', 'biologico'],
  },
  {
    value: 'bandeja',
    label: 'Bandeja',
    group: 'Outros',
    description: 'Kit descartável em bandeja estéril',
    keywords: ['bdj', 'esteril'],
  },
  {
    value: 'sessao',
    label: 'Sessão',
    group: 'Outros',
    description: 'Consumo por sessão de laser ou terapia',
    keywords: ['disparo', 'aplicacao', 'atendimento'],
  },
];

export const SUPPLY_CATEGORY_OPTIONS: CatalogOption[] = [
  // Proteção e Descartáveis
  {
    value: 'EPI & Descartáveis',
    label: 'EPI & Descartáveis',
    group: 'Proteção',
    description: 'Luvas, máscaras, toucas, aventais e propés',
    keywords: ['epi', 'protecao', 'descartavel', 'mascara', 'luva'],
  },
  {
    value: 'Descartáveis',
    label: 'Descartáveis Gerais',
    group: 'Proteção',
    description: 'Copos, lençol de papel, abaixadores de língua',
    keywords: ['papel', 'lencol', 'espatula', 'copo', 'guardanapo'],
  },
  {
    value: 'Luvas e Máscaras',
    label: 'Luvas e Máscaras',
    group: 'Proteção',
    description: 'Luva nitrílica, látex, cirúrgica estéril, N95/PFF2',
    keywords: ['nitrilica', 'latex', 'vinil', 'esteril', 'pff2', 'n95'],
  },
  {
    value: 'Aventais e Campos Cirúrgicos',
    label: 'Aventais e Campos Cirúrgicos',
    group: 'Proteção',
    description: 'Paramentação estéril, campos fenestrados e TNT',
    keywords: ['capote', 'tnt', 'sms', 'fenestrado', 'cirurgico'],
  },
  {
    value: 'Resíduos e Biossegurança',
    label: 'Resíduos e Biossegurança',
    group: 'Proteção',
    description: 'Descarpack, sacos infectantes e etiquetas de risco',
    keywords: ['descarpack', 'lixo', 'infectante', 'rss', 'coletor'],
  },

  // Estética e Harmonização
  {
    value: 'Estética Injetável',
    label: 'Estética Injetável',
    group: 'Estética',
    description: 'Toxinas, preenchedores e ativos injetáveis',
    keywords: ['hof', 'harmonizacao', 'injetavel', 'botox', 'acido'],
  },
  {
    value: 'Toxina Botulínica e Preenchedores',
    label: 'Toxina Botulínica e Preenchedores',
    group: 'Estética',
    description: 'Toxina botulínica tipo A e ácido hialurônico',
    keywords: ['botox', 'dysport', 'xeomin', 'hialuronico', 'preenchimento'],
  },
  {
    value: 'Bioestimuladores e Fios PDO',
    label: 'Bioestimuladores e Fios PDO',
    group: 'Estética',
    description: 'Hidroxiapatita, ácido poli-L-lático e fios faciais',
    keywords: ['sculptra', 'radiesse', 'elleva', 'pdo', 'colageno', 'fios'],
  },
  {
    value: 'Dermocosméticos e Peelings',
    label: 'Dermocosméticos e Peelings',
    group: 'Estética',
    description: 'Séruns, ácidos químicos, máscaras e protetores',
    keywords: ['peeling', 'serum', 'creme', 'mascara', 'acido', 'skincare'],
  },
  {
    value: 'Microagulhamento e Intradermoterapia',
    label: 'Microagulhamento e Intradermoterapia',
    group: 'Estética',
    description: 'Cartuchos dermapen, rollers e mesclas estéreis',
    keywords: ['dermapen', 'dermaroller', 'mesoterapia', 'enzima', 'skinbooster'],
  },
  {
    value: 'Laser e Eletroterapia',
    label: 'Laser e Eletroterapia',
    group: 'Estética',
    description: 'Ponteiras, gel condutor, óculos de proteção e eletrodos',
    keywords: ['ultrassom', 'radiofrequencia', 'criolipolise', 'manta', 'led'],
  },

  // Odontologia
  {
    value: 'Odontologia',
    label: 'Odontologia Geral',
    group: 'Odontologia',
    description: 'Insumos odontológicos de uso rotineiro',
    keywords: ['odonto', 'dentista', 'clinica dental', 'bucal'],
  },
  {
    value: 'Dentística e Resinas',
    label: 'Dentística e Resinas',
    group: 'Odontologia',
    description: 'Resinas compostas, adesivos, ácido fosfórico e matrizes',
    keywords: ['resina', 'adesivo', 'restauracao', 'polimento', 'microbrush'],
  },
  {
    value: 'Anestésicos Odontológicos',
    label: 'Anestésicos Odontológicos',
    group: 'Odontologia',
    description: 'Tubetes de articaína, lidocaína, mepivacaína e benzocaína',
    keywords: ['articaina', 'lidocaina', 'mepivacaina', 'tubete', 'carpule'],
  },
  {
    value: 'Endodontia',
    label: 'Endodontia',
    group: 'Odontologia',
    description: 'Limas, cones de guta-percha, hipoclorito e cimentos',
    keywords: ['canal', 'lima', 'guta', 'edta', 'irrigacao'],
  },
  {
    value: 'Ortodontia',
    label: 'Ortodontia',
    group: 'Odontologia',
    description: 'Braquetes, fios ortodônticos, elásticos e bandas',
    keywords: ['aparelho', 'braquete', 'elastico', 'alinhador'],
  },
  {
    value: 'Implantodontia e Prótese',
    label: 'Implantodontia e Prótese',
    group: 'Odontologia',
    description: 'Implantes, biomateriais, enxertos, membranas e componentes',
    keywords: ['implante', 'enxerto', 'osso', 'membrana', 'protese', 'coroa'],
  },
  {
    value: 'Moldagem e Profilaxia',
    label: 'Moldagem e Profilaxia',
    group: 'Odontologia',
    description: 'Alginato, silicones, gesso, pasta profilática e flúor',
    keywords: ['alginato', 'silicone', 'gesso', 'limpeza', 'clareamento'],
  },
  {
    value: 'Radiologia Odontológica',
    label: 'Radiologia Odontológica',
    group: 'Odontologia',
    description: 'Filmes periapicais, posicionadores e protetores de sensor',
    keywords: ['raio-x', 'rx', 'filme', 'sensor', 'revelador'],
  },

  // Procedimentos e Cirurgia
  {
    value: 'Perfurocortantes',
    label: 'Perfurocortantes',
    group: 'Cirurgia',
    description: 'Agulhas, lâminas de bisturi, cânulas e escalpes',
    keywords: ['agulha', 'bisturi', 'lamina', 'canula', 'lanceta'],
  },
  {
    value: 'Agulhas, Seringas e Cânulas',
    label: 'Agulhas, Seringas e Cânulas',
    group: 'Cirurgia',
    description: 'Seringas luer lock/slip, microcânulas e agulhas hipodérmicas',
    keywords: ['seringa', 'luer', 'microcanula', 'insulina', 'hipodermica'],
  },
  {
    value: 'Sutura',
    label: 'Sutura',
    group: 'Cirurgia',
    description: 'Fios absorvíveis, nylon, seda, grampeadores e cola cirúrgica',
    keywords: ['fio', 'nylon', 'vicryl', 'monocryl', 'ponto', 'seda'],
  },
  {
    value: 'Curativos',
    label: 'Curativos e Coberturas',
    group: 'Cirurgia',
    description: 'Gazes, esparadrapo, micropore, filmes e hidrocoloides',
    keywords: ['gaze', 'micropore', 'esparadrapo', 'curativo', 'ferida', 'alginato'],
  },
  {
    value: 'Gaze, Algodão e Ataduras',
    label: 'Gaze, Algodão e Ataduras',
    group: 'Cirurgia',
    description: 'Compressas, algodão hidrófilo, swabs e faixas crepom',
    keywords: ['algodao', 'crepom', 'atadura', 'compressa', 'swab'],
  },
  {
    value: 'Acesso Venoso e Infusão',
    label: 'Acesso Venoso e Infusão',
    group: 'Cirurgia',
    description: 'Cateteres, jelcos, equipos, torneirinhas e garrotes',
    keywords: ['jelco', 'equipo', 'cateter', 'scalp', 'polifix', 'soroterapia'],
  },
  {
    value: 'Instrumental Cirúrgico',
    label: 'Instrumental Cirúrgico',
    group: 'Cirurgia',
    description: 'Pinças, tesouras, porta-agulhas, afastadores e cubas',
    keywords: ['pinca', 'tesoura', 'bisturi', 'inox', 'cuba'],
  },
  {
    value: 'Anestesia e Sedação',
    label: 'Anestesia e Sedação',
    group: 'Cirurgia',
    description: 'Circuitos, máscaras laríngeas, sondas e cânulas de Guedel',
    keywords: ['via aerea', 'sonda', 'tubo', 'intubacao', 'mascara'],
  },
  {
    value: 'Ortopedia e Imobilização',
    label: 'Ortopedia e Imobilização',
    group: 'Cirurgia',
    description: 'Atadura gessada, talas, malha tubular e tipoias',
    keywords: ['gesso', 'tala', 'imobilizacao', 'tipoia', 'ortese'],
  },

  // Medicamentos e Soluções
  {
    value: 'Medicamentos',
    label: 'Medicamentos Gerais',
    group: 'Medicamentos',
    description: 'Analgésicos, antitérmicos, antialérgicos e sintomáticos',
    keywords: ['remedio', 'farmacia', 'dipirona', 'paracetamol', 'comprimido'],
  },
  {
    value: 'Medicamentos Controlados',
    label: 'Medicamentos Controlados',
    group: 'Medicamentos',
    description: 'Itens sujeitos a controle especial (Portaria 344)',
    keywords: ['psicotropico', 'entorpecente', '344', 'receita', 'cofre'],
  },
  {
    value: 'Antibióticos e Anti-inflamatórios',
    label: 'Antibióticos e Anti-inflamatórios',
    group: 'Medicamentos',
    description: 'Antimicrobianos, corticoides e AINEs',
    keywords: ['antibiotico', 'corticoide', 'amoxicilina', 'dexametasona'],
  },
  {
    value: 'Anestésicos Tópicos e Locais',
    label: 'Anestésicos Tópicos e Locais',
    group: 'Medicamentos',
    description: 'Lidocaína pomada, frasco-ampola, prilocaína e bupivacaína',
    keywords: ['lidocaina', 'anestesico', 'pomada', 'topico', 'xylestesin'],
  },
  {
    value: 'Soluções Parenterais e Soros',
    label: 'Soluções Parenterais e Soros',
    group: 'Medicamentos',
    description: 'Soro fisiológico 0,9%, Ringer lactato, glicose e água estéril',
    keywords: ['soro', 'sf', 'fisiologico', 'ringer', 'agua', 'endovenoso'],
  },
  {
    value: 'Antissépticos',
    label: 'Antissépticos e Assepsia',
    group: 'Medicamentos',
    description: 'Álcool 70%, clorexidina, PVPI e soluções degermantes',
    keywords: ['alcool', 'clorexidina', 'pvpi', 'iodo', 'assepsia', 'degermante'],
  },
  {
    value: 'Vacinas e Imunobiológicos',
    label: 'Vacinas e Imunobiológicos',
    group: 'Medicamentos',
    description: 'Imunizantes de cadeia fria e soros hiperimunes',
    keywords: ['vacina', 'imunizacao', 'geladeira', 'cadeia fria'],
  },
  {
    value: 'Soroterapia e Vitaminas',
    label: 'Soroterapia e Vitaminas',
    group: 'Medicamentos',
    description: 'Complexos vitamínicos, aminoácidos e minerais injetáveis',
    keywords: ['vitamina', 'ferro', 'b12', 'aminoacido', 'protocolo'],
  },

  // Higiene, Esterilização e CME
  {
    value: 'Esterilização e CME',
    label: 'Esterilização e CME',
    group: 'Esterilização',
    description: 'Papel grau cirúrgico, selagem, detergente enzimático',
    keywords: ['autoclave', 'cme', 'enzimatico', 'esteril', 'grau cirurgico'],
  },
  {
    value: 'Indicadores Biológicos e Químicos',
    label: 'Indicadores Biológicos e Químicos',
    group: 'Esterilização',
    description: 'Ampolas biológicas, integradores e fitas zebradas',
    keywords: ['integrador', 'teste', 'fita', 'bowie', 'biologico'],
  },
  {
    value: 'Saneantes e Desinfetantes',
    label: 'Saneantes e Desinfetantes',
    group: 'Esterilização',
    description: 'Quaternário de amônio, ácido peracético e hipoclorito',
    keywords: ['desinfetante', 'peracetico', 'amonio', 'hipoclorito', 'superficie'],
  },
  {
    value: 'Higienização Hospitalar',
    label: 'Higienização Hospitalar',
    group: 'Esterilização',
    description: 'Sabonete antisséptico, álcool em gel, panos e mops',
    keywords: ['sabonete', 'alcool gel', 'limpeza', 'toalha', 'higiene'],
  },

  // Diagnóstico e Especialidades
  {
    value: 'Diagnóstico e Testes Rápidos',
    label: 'Diagnóstico e Testes Rápidos',
    group: 'Especialidades',
    description: 'Tiras de glicemia, testes rápidos, swabs e reagentes',
    keywords: ['teste rapido', 'glicemia', 'covid', 'gravidez', 'exame'],
  },
  {
    value: 'Laboratório e Coleta',
    label: 'Laboratório e Coleta',
    group: 'Especialidades',
    description: 'Tubos a vácuo, ponteiras, frascos coletores e lâminas',
    keywords: ['sangue', 'urina', 'vacuo', 'ponteira', 'pipeta', 'reagente'],
  },
  {
    value: 'Imagem, USG e ECG',
    label: 'Imagem, USG e ECG',
    group: 'Especialidades',
    description: 'Gel condutor, eletrodos, papel térmico e contrastes',
    keywords: ['ultrassom', 'eletrocardiograma', 'gel', 'eletrodo', 'contraste'],
  },
  {
    value: 'Dermatologia',
    label: 'Dermatologia',
    group: 'Especialidades',
    description: 'Punches, curetas, nitrogênio líquido e tópicos',
    keywords: ['pele', 'punch', 'biopsia', 'crioterapia'],
  },
  {
    value: 'Ginecologia e Obstetrícia',
    label: 'Ginecologia e Obstetrícia',
    group: 'Especialidades',
    description: 'Espéculos descartáveis, escovas cervicais e DIU',
    keywords: ['especulo', 'papanicolau', 'diu', 'citologia', 'preservativo'],
  },
  {
    value: 'Oftalmologia',
    label: 'Oftalmologia',
    group: 'Especialidades',
    description: 'Colírios diagnósticos, tampões oculares e fluoresceína',
    keywords: ['olho', 'colirio', 'ocular', 'lente'],
  },
  {
    value: 'Fisioterapia e Reabilitação',
    label: 'Fisioterapia e Reabilitação',
    group: 'Especialidades',
    description: 'Bandagens elásticas, agulhas de acupuntura e cremes',
    keywords: ['fisio', 'kinesio', 'acupuntura', 'bandagem', 'massagem'],
  },
  {
    value: 'Podologia',
    label: 'Podologia',
    group: 'Especialidades',
    description: 'Brocas, lixas descartáveis, órteses ungueais e emolientes',
    keywords: ['pe', 'unha', 'lixa', 'emoliente', 'calosidade'],
  },

  // Apoio, Gases e Administrativo
  {
    value: 'Oxigenoterapia e Gases Medicinais',
    label: 'Oxigenoterapia e Gases Medicinais',
    group: 'Apoio',
    description: 'Cilindros de O₂, cateter nasal, umidificadores e máscaras',
    keywords: ['oxigenio', 'o2', 'gas', 'inalacao', 'nebulizacao'],
  },
  {
    value: 'Nutrição Clínica e Enteral',
    label: 'Nutrição Clínica e Enteral',
    group: 'Apoio',
    description: 'Dietas enterais, frascos, sondas e suplementos',
    keywords: ['dieta', 'enteral', 'suplemento', 'alimentacao'],
  },
  {
    value: 'Peças e Manutenção',
    label: 'Peças e Manutenção',
    group: 'Apoio',
    description: 'Baterias, filtros, sensores, lâmpadas e calibração',
    keywords: ['equipamento', 'pilha', 'bateria', 'filtro', 'cabo', 'lampada'],
  },
  {
    value: 'Papelaria e Escritório',
    label: 'Papelaria e Escritório',
    group: 'Apoio',
    description: 'Papel A4, etiquetas térmicas, toners, receituários e canetas',
    keywords: ['etiqueta', 'toner', 'papel', 'impressora', 'caneta', 'pasta'],
  },
  {
    value: 'Copa e Limpeza Geral',
    label: 'Copa e Limpeza Geral',
    group: 'Apoio',
    description: 'Café, água, papel higiênico e materiais de apoio',
    keywords: ['cafe', 'agua', 'saco de lixo', 'detergente', 'copa'],
  },
];
