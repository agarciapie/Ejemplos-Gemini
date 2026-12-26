# Disseny 3D Paramètric — Subjecció Magnètica (`ESP32-S3-Touch-AMOLED-1.75C`)

Aquesta carpeta conté els models paramètrics en **OpenSCAD** del sistema d'ancoratge magnètic amb guia antirotació a `0°` per muntar el dispositiu a la part superior del grip del putter.

## Fitxers inclosos
* `mount_params.scad` — Totes les dimensions i toleràncies centralitzades (diàmetre de la placa `49,0 mm`, imants `Ø6×2 mm`, creu asimètrica i folgança d'impressió `0,25 mm`).
* `grip_magnetic_base.scad` — **Peça 1:** Base que s'enrosca al forat posterior del grip amb 4 imants, marca d'alineació (`+X` = direcció al forat) i relleu en creu asimètrica.
* `device_rear_adapter.scad` — **Peça 2:** Adaptador posterior fi per enganxar al darrere de la carcassa d'alumini de la Waveshare (amb cinta 3M VHB de 0,8 mm), amb rebaix femella i 4 imants encarats. Deixa lliures el port **USB-C** i els botons **PWR/BOOT**.
* `assembly_preview.scad` — Vista explosionada de totes les peces juntes per revisar l'encaix a OpenSCAD (canvia `explode_gap = 0` per comprovar l'acoblament tancat).

## Com exportar a `.STL` per imprimir
1. Instal·la **OpenSCAD** (gratuït, [openscad.org](https://openscad.org/)).
2. Obre `grip_magnetic_base.scad`, prem **`F6`** (*Render*) i després **File → Export → Export as STL**.
3. Repeteix el mateix amb `device_rear_adapter.scad`.

## Recomanacions d'impressió i muntatge
* **Material:** **PETG** o **ASA** (resisteix millor el sol a l'estiu dins la bossa de golf que el PLA estàndard).
* **Paràmetres:** Altura de capa `0,16 mm`, `4 perímetres`, farcit `40% Gyroid`.
* **Imants:** **8 imants de neodimi `Ø6×2 mm N52`** (4 a la base + 4 a l'adaptador), fixats amb una gota de cianoacrilat.
  * *Consell:* Comprova la polaritat abans d'enganxar-los (i alterna `N-S-N-S` en diagonal perquè s'autocentrïn amb força i només atreguin a `0°`).
* **Alineació al putter:** Enrosca la base al grip deixant la **marca triangular de la vora** apuntant exactament en perpendicular a la cara del putter (cap a l'objectiu). Enganxa l'adaptador darrere la placa fent coincidir la mateixa marca amb l'eix `+X` de la pantalla.
