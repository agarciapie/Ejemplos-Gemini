# Putt Analyzer — ESP32-S3-Touch-AMOLED-1.75C

Dispositiu intel·ligent muntat a la part superior del grip del putter amb pantalla tàctil AMOLED circular (`466×466 px`) i IMU de 6 eixos (`QMI8658`) per ajudar en el posicionament sobre el green i analitzar cada *putt* a l'instant.

## Maquinari Objectiu
* **Placa:** Waveshare `ESP32-S3-Touch-AMOLED-1.75C`
* **MCU:** ESP32-S3R8 (Dual-core 240 MHz, 8 MB OPI PSRAM, 16 MB Flash)
* **Pantalla:** AMOLED 1.75" `466×466` (`CO5300` via QSPI) + Tàctil `CST9217` (I2C)
* **IMU:** `QMI8658` (6 eixos: acceleròmetre 3D + giroscopi 3D)
* **Energia:** PMIC `AXP2101` + bateria LiPo 3.7V
* **Fixació:** Base magnètica (4 imants de neodimi) amb cargol al forat del grip i guia central antirotació a `0°`.

## Com obrir aquest projecte a VS Code (PlatformIO)
1. Obre **Visual Studio Code**.
2. Ves a la pestanya d'Extensions (`Ctrl+Shift+X`), cerca **PlatformIO IDE** i instal·la-la.
3. Un cop instal·lada (reinicia VS Code si t'ho demana), obre aquesta carpeta (`Ejemplos Gemini/putt-analyzer`).
4. PlatformIO descarregarà automàticament la toolchain d'ESP32-S3 i les llibreries definides a `platformio.ini`.
5. Per compilar (fins i tot sense tenir encara la placa connectada): prem la icona de **Build (✓)** a la barra inferior de VS Code.

## Estructura de Carpetes
```text
putt-analyzer/
├── platformio.ini            # Configuració ESP32-S3R8, PSRAM i llibreries
├── include/
│   ├── board_pins.h          # Mapa de pins Waveshare 1.75C
│   ├── putt_config.h         # Paràmetres per defecte (sistema mètric, putter, Stimp)
│   ├── putt_types.h          # Estructures de dades IMU, Setup, Mètriques i Replay
│   └── putt_engine.h         # Interfície del motor DSP portable (C++17)
├── src/
│   ├── main.cpp              # Punt d'entrada i arquitectura Dual-Core (FreeRTOS)
│   └── putt_engine.cpp       # Màquina d'estats del putt, nivellament i càlcul de mètriques
├── tests/
│   └── test_putt_engine.cpp  # Banc de proves amb dades IMU sintètiques a 500 Hz
├── sim/
│   ├── index.html            # Simulador interactiu AMOLED 466×466 (obrir al navegador)
│   ├── styles.css
│   └── app.js
├── docs/
│   └── coordinate_system.md  # Convenció d'eixos IMU i ancoratge magnètic
└── cad/                      # (Proper pas) Models 3D de la base magnètica i adaptador
```

## Unitats per defecte
* **Sistema mètric:** `cm` (longitud del stroke), `m` (rodament estimat), `mm` (desviació d'impacte), `km/h` (velocitat), `°` (angles).
* Commutable a sistema imperial (`in`, `ft`, `mph`) des de la configuració.
