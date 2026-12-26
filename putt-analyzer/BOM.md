# Llista de Materials (BOM) — Putt Analyzer (`ESP32-S3-Touch-AMOLED-1.75C`)

Llista completa de components electrònics, mecànics i consumibles necessaris per construir el dispositiu complet amb ancoratge magnètic al grip del putter.

> [!TIP]
> **Atenció en comprar la placa Waveshare:** Existeixen dues referències de la `ESP32-S3-Touch-AMOLED-1.75C`: **amb bateria inclosa (SKU 33691)** i **sense bateria (SKU 33692)**. Es recomana triar directament la versió **amb bateria inclosa** perquè ja encaixa a mida dins la carcassa d'alumini amb el connector `MX1.25`.

---

## 1. Materials Obligatoris

| # | Quantitat | Component i descripció | Proveïdors recomanats | Preu orientatiu |
| :---: | :---: | :--- | :--- | :---: |
| 1 | 1 ud. | **Waveshare ESP32-S3-Touch-AMOLED-1.75C** (carcassa alumini CNC, pantalla circular 466×466 `CO5300`, tàctil `CST9217`, IMU `QMI8658`, PMIC `AXP2101`, **versió amb bateria LiPo 3,7 V inclosa — SKU 33691**) | Waveshare Store, Amazon.es, RobotShop Europe, AliExpress (Waveshare Official) | **49 – 63 €** |
| 2 | 1 ud. | **Impressió 3D Peça 1:** `cad/grip_magnetic_base.stl` (Base amb cargol al grip i creu antirotació). Material: **PETG negre** (0,16 mm, 50% farcit) o **Nylon PA12 MJF negre** | Wallapop (maker local), FabLab, JLCPCB 3D (`jlc3dp.com`), Craftcloud3D | **3 – 6 €** |
| 3 | 1 ud. | **Impressió 3D Peça 2:** `cad/device_rear_adapter.stl` (Adaptador posterior `Ø49 mm` per a la carcassa d'alumini). Mateix material que la Peça 1 | Wallapop (maker local), FabLab, JLCPCB 3D (`jlc3dp.com`), Craftcloud3D | **3 – 6 €** |
| 4 | 8 uds. *(paquet 20–50)* | **Imants de neodimi `Ø6 × 2 mm` grau N52** (4 per a la base del grip + 4 per a l'adaptador posterior; es ven en paquets petits) | Amazon.es, Supermagnete, AliExpress | **6 – 9 €** |
| 5 | 1 tira / disc | **Cinta adhesiva de doble cara 3M VHB** (gruix `0,8 mm` o `1,1 mm`, tipus 4910 / 5952) per fixar l'adaptador 3D darrere la carcassa d'alumini | Amazon.es, Leroy Merlin, ferreteria local | **5 – 8 €** |
| 6 | 1 tub | **Adhesiu cianoacrilat (Super Glue / Loctite gel)** per fixar els 8 imants dins els allotjaments de les peces 3D | Ferreteria, supermercat, Amazon.es | **3 – 4 €** |
| 7 | 1 ud. | **Cable USB-C de dades** (imprescindible que transfereixi dades, no només càrrega, per programar l'ESP32-S3 des de VS Code / PlatformIO) | Qualsevol botiga d'electrònica / Amazon.es *(molts usuaris ja en tenen)* | **0 – 6 €** |

---

## 2. Materials Opcionals (Recomanats)

| # | Quantitat | Component i descripció | Proveïdors recomanats | Preu orientatiu |
| :---: | :---: | :--- | :--- | :---: |
| 8 | 1 ud. | **Targeta MicroSD (8 GB – 32 GB, Class 10, FAT32)** per desar registres bruts de la IMU (*data logger* a la Fase 5) i historial llarg de sessions | Amazon.es, PcComponentes, MediaMarkt | **5 – 8 €** |
| 9 | 1 ud. | **Bateria LiPo 3,7 V (350–500 mAh) amb connector `MX1.25` (2 pins)** — *només necessària si compres la placa SKU 33692 sense bateria* | Amazon.es, AliExpress, botigues d'electrònica | **6 – 9 €** *(si no ve inclosa)* |
| 10 | 1 ud. | **Tovalloleta d'alcohol isopropílic** per netejar la part posterior d'alumini abans d'aplicar la cinta 3M VHB | Farmàcia, ferreteria | **1 – 2 €** |
| 11 | 1 ud. | **Peu de rei digital (calibre)** *(útil si vols verificar el diàmetre exacte `49,0 mm` de la carcassa abans d'imprimir la Peça 2)* | Amazon.es, ferreteria | **10 – 15 €** *(opcional)* |

---

## 3. Resum de Pressupost Estimat

* **Cost mínim estimat** *(amb placa amb bateria, impressió local i reutilitzant cable USB-C / cola)*: **~62 – 75 €**
* **Cost complet estimat** *(comprant tot nou + impressió industrial Nylon PA12 amb enviament + MicroSD)*: **~85 – 105 €**

---

## 4. Notes Pràctiques de Compra
1. **Enviament de la impressió 3D:** Si encarregues les peces a **JLCPCB 3D**, l'enviament econòmic sol costar uns `7 – 10 €` addicionals (per tant surt molt a compte demanar **2 jocs** de peces per tenir recanvi per només ~5 € extra!).
2. **Polaritat dels imants:** Abans d'enganxar-los amb cianoacrilat, marca'ls amb retolador permanent i alterna polaritats `N-S-N-S` en diagonal perquè el dispositiu s'autocentri amb força i només encaixi a `0°`.
3. **Verificació de la carcassa:** Si imprimeixes abans de rebre la placa, posa `adapter_lip_h = 0;` a `cad/mount_params.scad` perquè l'adaptador sigui completament pla i no depengui de dècimes de mil·límetre del diàmetre exterior.
