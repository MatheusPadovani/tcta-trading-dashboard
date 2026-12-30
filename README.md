# TCTA — Trend Classification Trading Algorithm

Painel interativo desenvolvido como complemento ao artigo e Trabalho de Conclusão de Curso (**FT/UNICAMP, 2021**) para explorar os resultados, a acurácia direcional e o comportamento do algoritmo de *trade* **TCTA**, baseado em classificação de séries temporais (**K-Means**) e previsão de tendência (**FCNN / DNN** e **LSTM**) em 20 ativos do Ibovespa.

> **Acesse o site interativo online:**  
> **[https://matheuspadovani.github.io/tcta-trading-dashboard/](https://matheuspadovani.github.io/tcta-trading-dashboard/)**

> **Artigo Publicado (ENIAC 2021 — SBC OpenLib):**  
> *A stock trading algorithm based on trend forecasting and time series classification*  
> **Autores:** Matheus Rosisca Padovani e João Roberto Bertini Junior (FT/UNICAMP)  
> **Evento:** Anais do XVIII Encontro Nacional de Inteligência Artificial e Computacional (ENIAC 2021), pp. 422–433, SBC  
> **Link oficial:** [https://sol.sbc.org.br/index.php/eniac/article/view/18272](https://sol.sbc.org.br/index.php/eniac/article/view/18272)  
> **DOI:** [https://doi.org/10.5753/eniac.2021.18272](https://doi.org/10.5753/eniac.2021.18272)

---

## Resumo da Pesquisa

O **TCTA (*Trend Classification Trading Algorithm*)** transforma a previsão de preços em um problema de **classificação de tendências**:

1. **Janelas deslizantes & ROC:** divide a série diária de fechamento em segmentos de 5 pregões (sobreposição de 4) e calcula a variação percentual relativa ao primeiro dia (`ROC1..ROC4`).
2. **Rotulagem não supervisionada:** aplica **K-Means (`k=3`)** para agrupar os segmentos em **Alta (`U`)**, **Constante (`C`)** e **Baixa (`D`)**.
3. **Modelagem profunda:** codifica sequências de 5 rótulos consecutivos em *one-hot* (dimensão 15) e treina redes **DNN (FCNN)** e **LSTM** para prever a próxima tendência.
4. **Regra de operação (Algoritmo 1):** compra ou fecha posição vendida ao prever `U`; vende ou abre posição vendida (*short*) ao prever `D`; mantém posição ao prever `C` — operando com taxa B3 de **0,03%** por transação sobre capital inicial de **R$ 10.000**.

### Principais Resultados (Tabela 4 — 20 ativos da B3, 16/01/2020 a 21/06/2021)

| Estratégia | Média (%) | Desvio Padrão (%) | Média s/ Outliers (%) | Vitórias em 1º | Acima de Buy & Hold |
| :--- | ---: | ---: | ---: | :---: | :---: |
| **TCTA-DNN (FCNN)** | **+20,79%** | 74,26% | +4,61% | **7 / 20** | 13 / 20 |
| **TCTA-LSTM** | **+19,96%** | 68,31% | **+8,02%** | 4 / 20 | **14 / 20** |
| Bollinger (5, 1.5σ) | −1,02% | 61,76% | −11,95% | 5 / 20 | 8 / 20 |
| Buy & Hold | −3,04% | 34,80% | −8,80% | 3 / 20 | — |
| MACD (EMA5/10) | −5,47% | 39,39% | −6,56% | 1 / 20 | 9 / 20 |

> *Na análise causal (sem sobreposição temporal) realizada na reexecução com os pesos `.h5` originais (`17/20` ativos com série histórica disponível no Yahoo Finance em 2026), os modelos TCTA também obtiveram o maior acerto direcional em 5 dias (`LSTM`: **51,8%**; `FCNN`: **51,0%**) frente a `MACD` (`49,4%`) e `Bollinger` (`46,7%`).*

---

## O que o Painel Oferece

- **Visão Geral & Ranking:** KPIs da Tabela 4, boxplot (Figura 3), média completa vs. sem outliers, mapa de retornos por setor da B3 e tabela ordenável com exportação CSV.
- **Explorador de Ação:** patrimônio na reexecução causal, sinais de **Compra (▲) / Venda (▼)** com **Bandas de Bollinger**, curva de **Drawdown**, métricas risco-retorno, classificação K-Means (Figura 1), perfil médio ROC (Figura 2), série 2010–2021 e log de operações.
- **Acurácia & Previsões:** matrizes de confusão 3×3 (agregada ou por ativo), Precisão/Recall/F1, viés Real vs. Previsto, **filtro interativo de confiança *softmax***, **matrizes de transição de Markov `P(t+1|t)`**, acerto direcional 1d/5d e diagnóstico de colapso de classe.
- **Comparador & Estatística:** risco × retorno, vitórias, **estresse por regimes de 2020–2021** (Crash COVID-19, Recuperação e 1º Sem/2021), **testes de significância (Wilcoxon e *t* pareado + Cohen's *d*)** e auditoria Artigo vs. Reexecução.
- **Simulador de Carteira:** carteira equiponderada customizável, capital inicial, sensibilidade à taxa operacional (`0,00%` a `0,50%`), patrimônio e drawdown agregados.
- **Clusters & Ablação:** distribuição `U/C/D` (Tabela 3) e inventário de ablação dos experimentos `.h5` históricos.
- **Sobre a Pesquisa & Citação:** fluxo do Algoritmo 1, correspondência artigo ↔ código, notas de reprodutibilidade e citações prontas (**ABNT, SBC, APA e BibTeX**) com botão de copiar.

---

## Como Citar

```bibtex
@inproceedings{padovani2021tcta,
  author    = {Matheus Rosisca Padovani and Jo{\~a}o Roberto Bertini Junior},
  title     = {A stock trading algorithm based on trend forecasting and time series classification},
  booktitle = {Anais do XVIII Encontro Nacional de Intelig{\^e}ncia Artificial e Computacional (ENIAC)},
  location  = {Online},
  year      = {2021},
  pages     = {422--433},
  publisher = {Sociedade Brasileira de Computa{\c{c}}{\~a}o (SBC)},
  address   = {Porto Alegre, RS, Brasil},
  issn      = {2763-9061},
  doi       = {10.5753/eniac.2021.18272},
  url       = {https://sol.sbc.org.br/index.php/eniac/article/view/18272}
}
```
