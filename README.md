# WSM — Wave Simulation Model

Simulador interativo 3D/2D **100% client-side** (zero backend, pronto para **GitHub Pages**) para estudo, visualização e comparação preliminar de ondas costeiras, estruturas de contenção, transporte de sedimentos e evolução morfodinâmica multi-anual.

> **Aviso Técnico (Modelo Paramétrico / Conceitual):** Onda linear (Airy), galgamento (EurOtop 2018), estabilidade de armadura (Van der Meer 1988 / Hudson 1959), perfil de equilíbrio de Dean, solapamento frontal, deriva litorânea CERC e evolução multi-anual (Hallermeier / Bruun) são estimativas paramétricas para estudo e comparação preliminar — **não substituem** ensaios físicos em canal de ondas nem modelagem numérica executiva (XBeach, Delft3D, SWASH, OpenFOAM).

## Recursos Principais

- **5 vistas sincronizadas** sobre o mesmo estado físico-temporal (`Ano 0` a `Ano 10`):
  - **3D Livre (Órbita)** — Three.js WebGL com ondas oblíquas, arrebentação, espuma, spray de galgamento, pluma de sedimento e setas de deriva CERC;
  - **Corte Transversal** — projeção ortográfica lateral destacando nível da maré, coroamento ($R_c$), espraiamento ($R_{2\%}$), solapamento e seção estrutural completa;
  - **Corte Longitudinal / Planta** — direção de incidência e deriva litorânea;
  - **Perfil 2D (CE-Tools)** — perfil contínuo de onda, espraiamento × refluxo, vetores de velocidade, cotas e comparativo com a linha base do Ano 0;
  - **Evolução Temporal (Anos)** — mapa em planta (500 m, acreção em verde × erosão em vermelho), série temporal (Centro, Barlamar e Sotamar) e exportação CSV.
- **Catálogo de 7 famílias / 8 configurações de contenção costeira:**
  - Praia Natural (Dissipativa)
  - Bagwall (Geocontêineres / Geotubos)
  - Muro de Concreto tipo Lego (Blocos)
  - Muro Vertical de Concreto e Muro Recurvo (Defletor de Onda)
  - Enrocamento de Pedra — seção tipo transversal com crista de `0,80 m`, face posterior vertical, dente de fundação (`0,80 × 1,00 m`), envoltória filtrante em geotêxtil (Bidim), aterro compactado no fundo e controle de massa da rocha ($W_{50}$ em toneladas → $D_{n50}$, $P_{\text{VdM}}$, Van der Meer e Hudson)
  - Revestimento Escalonado (Degraus)
  - Quebra-mar Destacado (Submerso / Emerso)
- **Cenários reais do SPAC (somente leitura):** presets embutidos de Natal (RN), Areia Branca (RN) e Recife (PE), além de leitor isolado opcional quando servido ao lado de `sistema_controle_mares/data/`.
- **Referência de crescimento pelo vento:** Young & Verhagen (1996) / CEM.

## Estrutura do Projeto

```text
WaveSimModel/
├── index.html
├── css/
│   └── styles.css
├── js/
│   ├── waveEngine3d.js        # Dispersão linear (Airy), shoaling, Snell, Iribarren, vento CEM
│   ├── defenseEngine.js       # Catálogo + EurOtop (2018) + Hudson (1959) + Van der Meer (1988)
│   ├── sedimentEngine.js      # Dean, Ferguson & Church, erosão, solapamento e CERC
│   ├── temporalEngine.js      # Evolução multi-anual acoplada (1–10 anos) + exportação CSV
│   ├── spacScenarioLoader.js  # Presets SPAC + leitura isolada opcional
│   ├── tankRenderer3d.js      # Renderizador 3D WebGL (Three.js)
│   ├── runupCanvas2d.js       # Renderizador Perfil 2D (CE-Tools)
│   ├── temporalCanvas.js      # Renderizador planta temporal + curvas multi-anuais
│   └── app.js                 # Controlador de interface
└── tests/
    └── test_wave_tank.js      # 8 blocos de testes unitários físicos em Node.js
```

## Como Executar Localmente

Por usar ES Modules (`type="module"`), abra via servidor HTTP estático:

```bash
python -m http.server 8770
```

Depois acesse `http://127.0.0.1:8770/`.

### Testes Unitários Físicos

```bash
node tests/test_wave_tank.js
```

## Publicação no GitHub Pages

1. Em **Settings → Pages**, selecione **Deploy from a branch**, branch `main` e pasta `/ (root)`.
2. Acesse `https://llsantiago.github.io/WaveSimModel/`.
