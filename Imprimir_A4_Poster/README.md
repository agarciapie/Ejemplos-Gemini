# 🖨️ FotoPoster A4 — Imprimeix Imatges en Múltiples Fulls A4

Aplicació d'escriptori en Python que permet carregar qualsevol imatge i dividir-la en **tants fulls A4 com es vulgui** per crear pòsters, murals o impressions de gran format amb una impressora domèstica estàndard.

---

## ✨ Característiques Principals

1. **Nombre de fulls A4 personalitzable (al menú i interfície)**:
   - Tria qualsevol combinació de **Columnes (horitzontals)** i **Files (verticals)** des de `1×1` fins a `20×20` (o més!).
   - Botons ràpids per a distribucions típiques: `1×1` (1 full), `2×1` (2 fulls), `2×2` (4 fulls), `3×2` (6 fulls), `3×3` (9 fulls), `4×3` (12 fulls), `4×4` (16 fulls).
   - Càlcul i visualització instantània de les **dimensions totals del pòster en centímetres** (ex: *42.0 × 59.4 cm*).

2. **Color o Escala de Grisos**:
   - 🌈 **Color**: conserva els colors originals de la fotografia o disseny.
   - ⚪⚫ **Escala de grisos**: conversió automàtica a blanc i negre per estalviar tinta o aconseguir un estil clàssic.
   - Es pot commutar amb un sol clic tant des del tauler lateral com des de la barra superior de menú (`Color`).

3. **Orientació del Paper**:
   - 📄 **Retrat (Vertical)**: fulls A4 estàndard de 210 × 297 mm.
   - 📑 **Apaïsat (Landscape / Horitzontal)**: fulls A4 girats de 297 × 210 mm.
   - La graella i les proporcions s'ajusten immediatament.

4. **Vista Prèvia Interactiva en Temps Real**:
   - **Mode Graella Completa (Mural)**: Mostra tot el pòster amb les línies vermelles delimitadores de cada full A4 i el número de full corresponent.
   - **Mode Full Individual**: Permet navegar pàgina per pàgina (`◀ Anterior` / `Següent ▶`) per inspeccionar exactament què s'imprimirà a cada full abans de gastar paper o tinta.

5. **Ajustaments i Eines de Muntatge de Pòster**:
   - **Mode d'ajust**:
     - *Ajustar per omplir*: omple completament tots els fulls sense deixar marges blancs.
     - *Encaixar sencera*: manté la proporció de la imatge sense retallar cap detall.
     - *Estirar per cobrir*: escala per cobrir tot el llenç.
   - **Marques de tall**: línies discretes a les cantonades per facilitar el tall recte amb cúter o tisores.
   - **Numeració de fulls**: peu de pàgina amb número de full i coordenades (`Full 1/4 - Fila 1, Col 1`) per no equivocar-se en enganxar el mural.
   - **Marge de solapament (Overlap)**: opció d'afegir 5 mm, 10 mm o 15 mm de solapament per enganxar full sobre full.

6. **Opcions d'Exportació i Impressió**:
   - 💾 **Desar com a PDF d'alta resolució (300 DPI)**: genera un document PDF multi-pàgina a mida A4 exacta llest per imprimir o portar a una copisteria.
   - 🖨️ **Imprimir directament**: envia els fulls a la impressora predeterminada de Windows amb un sol clic.
   - 🖼️ **Exportar en imatges soltes (PNG)**: desa cada full A4 com una imatge independent en una carpeta.

---

## 🚀 Com Executar l'Aplicació

### Opció 1: Doble clic directe (Windows)
Fes doble clic al fitxer:
```
Executar_FotoPoster.bat
```

### Opció 2: Des del terminal
1. Assegura't de tenir instal·lat Python 3.8+ i Pillow:
   ```bash
   pip install -r requirements.txt
   ```
2. Executa l'aplicació:
   ```bash
   python app.py
   ```

---

## ⌨️ Dreceres de Teclat

- `Ctrl + O`: Obrir una imatge.
- `Ctrl + S`: Desar el pòster com a PDF.
- `Ctrl + P`: Imprimir directament a la impressora predeterminada.

---

## ✂️ Consells per Muntar el Pòster

1. **Ajust de la impressora**: A l'obrir el PDF i imprimir, comprova que l'opció d'escala estigui a **"Mida real" (100%)** i no a "Ajustar al full", per garantir que les mesures coincideixin a la perfecció.
2. **Tall**: Retalla només una de les vores contigües (per exemple, sempre la vora dreta i la vora inferior) si fas servir el marge de solapament.
3. **Muntatge**: Enganxa els fulls començant per la cantonada superior esquerra (Fila 1, Columna 1) avançant cap a la dreta i cap avall.
