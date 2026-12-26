# Convenció d'Eixos i Ancoratge Mecànic (`Fase 0`)

Perquè les mètriques (`Face angle`, `Path`, `Length`, `Tempo`, `Strike`) siguin consistents entre sessions, l'orientació del dispositiu respecte a la cara del putter ha de ser sempre idèntica.

## 1. Sistema d'Ancoratge Magnètic
* **Base fixa al grip:** Cargol cònic gruixut enroscat al forat superior del grip, amb **4 imants de neodimi** (Ø6×2 mm N52) i una **guia central en creu asimètrica** (o polaritats alternades) perquè el dispositiu només encaixi a **`0°` exactes**.
* **Alineació inicial:** La marca blanca de la base ha d'apuntar **en la direcció de l'objectiu** (perpendicular a la cara del putter, cap al forat).
* **Adaptador posterior:** Tapa fina impresa en 3D acoblada darrere de la placa `ESP32-S3-Touch-AMOLED-1.75C`, deixant lliures el port USB-C i els botons laterals.

## 2. Convenció d'Eixos del Sensor (`QMI8658`)

Assumint un jugador **dretà** en posició d'adreçament (*address*), mirant la pantalla des de dalt del grip:

| Eix | Direcció física (dretà) | Què mesura en un putt |
| :--- | :--- | :--- |
| **`+X`** | **Cap a l'objectiu** (perpendicular a la cara del putter, cap al forat) | Acceleració lineal endavant/enrere; pendent pujada/baixada del green |
| **`+Y`** | **Cap al taló (*heel*) / cos del jugador** (al llarg de la cara del putter) | Inclinació del *lie* lateral; caiguda esquerra/dreta del green |
| **`+Z`** | **Sortint de la pantalla cap amunt**, seguint l'eix del *shaft* | **Rotació sobre `Z` (`gz`) = obertura/tancament de la cara (`Face angle`) i torsió d'impacte (`Strike toe/heel`)** |

> [!NOTE]
> * Quan s'activa el mode **Esquerrà (`LEFT_HANDED`)**, el firmware inverteix automàticament els signes de `X` i de rotació sobre `Z` per mantenir la convenció universal (`+` = Open, `-` = Closed).
> * Un cop rebem la placa física (`Fase 1`), verificarem la correspondència exacta entre els eixos interns del silici `QMI8658` i la serigrafia de la pantalla `CO5300`, aplicant una matriu de rotació fixa al driver si cal.

## 3. Model Cinemàtic Bàsic (Grip → Cap del Putter)

Amb el sensor situat a la part superior del grip i una longitud efectiva de pal $L$ (en metres, p. ex. `0.8636 m`):
* **Velocitat tangencial del cap del pal:** $v_{\text{club}} \approx \omega_{\text{swing}} \cdot L$ (combinada amb la translació lineal de les mans).
* **Longitud de *Backstroke* / *Follow-through*:** integració de $v_{\text{club}}$ dins de les finestres temporals detectades per la màquina d'estats.
* **Rodament estimat (*Est. roll*):** funció calibrable a partir de $v_{\text{ball}} = k_{\text{COR}} \cdot v_{\text{club}}$ i la velocitat del green (`Stimp`).
