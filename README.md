# 🏥 DDV CLINIC — Gestão Inteligente de Insumos Clínicos

> Plataforma SaaS (MVP) desenvolvida para controle operacional e financeiro de estoque em clínicas de saúde, focada na eliminação de perdas por validade e rastreabilidade completa de procedimentos.

🔗 **Aplicação em Produção:** [ddv-clinic.vercel.app](https://ddv-clinic.vercel.app)

---

## 🎯 Problema & Solução
Clínicas de pequeno e médio porte frequentemente enfrentam perdas financeiras por vencimento de insumos, falta de controle na baixa de materiais por procedimento e ausência de previsibilidade de compras. O **DDV CLINIC** resolve esses gargalos unindo regras de negócio logísticas a uma interface web rápida e responsiva.

## ✨ Principais Funcionalidades
* **Controle de Lotes e Validade (Regra FEFO):** Priorização automática de saída dos lotes com vencimento mais próximo (*First-Expire, First-Out*) e alertas preventivos.
* **Baixa Inteligente por Kits:** Consumo automatizado de múltiplos insumos vinculados a cada tipo de procedimento clínico.
* **Trilha de Auditoria Imutável:** Registro histórico de todas as entradas, saídas, ajustes e movimentações críticas para governança operacional.
* **Painel Financeiro e Cotações:** Acompanhamento de custos de estoque, cotações aprovadas e indicadores operacionais em tempo real.
* **Autenticação e Banco na Nuvem:** Isolamento de dados por clínica com sincronização em tempo real via Firebase.

## 🛠️ Stack Tecnológica
* **Front-end:** React, TypeScript, Vite, Tailwind CSS
* **Back-end & Cloud:** Firebase (Authentication & Cloud Firestore)
* **Deploy & Versionamento:** Vercel, Git & GitHub

## 📐 Engenharia de Software Aplicada
O projeto foi estruturado a partir de levantamento formal de requisitos e modelagem de processos, contemplando **34 requisitos funcionais** e **25 regras de negócio** voltadas à integridade de estoque e rastreabilidade.
