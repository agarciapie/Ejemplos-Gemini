"""
Mòdul de processament d'imatges i generació de pòsters en múltiples fulls A4.
"""

from dataclasses import dataclass
from typing import List, Tuple, Optional
import os
import tempfile
from PIL import Image, ImageDraw, ImageFont, ImageOps

# Dimensions estàndard A4 en mil·límetres
A4_PORTRAIT_MM = (210.0, 297.0)
A4_LANDSCAPE_MM = (297.0, 210.0)


@dataclass
class PosterConfig:
    cols: int = 2
    rows: int = 2
    orientation: str = "portrait"       # "portrait" (retrat) o "landscape" (apaïsat)
    color_mode: str = "color"           # "color" o "grayscale"
    fit_mode: str = "fill"              # "fill" (ajustar per omplir), "fit" (encaixar), "stretch" (estirar)
    dpi: int = 300                      # 300 per alta qualitat, 150 per ràpid
    margin_overlap_mm: float = 0.0      # marge de solapament per enganxar (mm)
    add_cut_marks: bool = True          # guies de tall a les cantonades
    add_page_numbers: bool = True       # numeració de full (ex: Full 1/4)
    background_color: Tuple[int, int, int] = (255, 255, 255)

    @property
    def total_sheets(self) -> int:
        return self.cols * self.rows

    @property
    def sheet_size_mm(self) -> Tuple[float, float]:
        if self.orientation == "landscape":
            return A4_LANDSCAPE_MM
        return A4_PORTRAIT_MM

    @property
    def total_size_mm(self) -> Tuple[float, float]:
        sw, sh = self.sheet_size_mm
        return (sw * self.cols, sh * self.rows)

    @property
    def total_size_cm(self) -> Tuple[float, float]:
        tw, th = self.total_size_mm
        return (tw / 10.0, th / 10.0)

    @property
    def sheet_size_px(self) -> Tuple[int, int]:
        sw, sh = self.sheet_size_mm
        px_w = round(sw / 25.4 * self.dpi)
        px_h = round(sh / 25.4 * self.dpi)
        return (px_w, px_h)


class PosterProcessor:
    """Classe encarregada de redimensionar, dividir i exportar la imatge en fulls A4."""

    def __init__(self, image_path: Optional[str] = None):
        self.image_path: Optional[str] = None
        self.source_image: Optional[Image.Image] = None
        if image_path:
            self.load_image(image_path)

    def load_image(self, path: str):
        """Carrega la imatge des del disc."""
        if not os.path.exists(path):
            raise FileNotFoundError(f"No s'ha trobat el fitxer: {path}")
        self.image_path = path
        # Obrir i convertir a RGB per assegurar consistència (ex: des de RGBA, CMYK, etc.)
        with Image.open(path) as img:
            # Respectar orientació EXIF si existeix
            img = ImageOps.exif_transpose(img)
            self.source_image = img.convert("RGB")

    def is_loaded(self) -> bool:
        return self.source_image is not None

    def get_source_dimensions(self) -> Optional[Tuple[int, int]]:
        if self.source_image:
            return self.source_image.size
        return None

    def _prepare_canvas(self, config: PosterConfig, target_w: int, target_h: int) -> Image.Image:
        """Aplica redimensionament, ajust, color/grisos i crea el llenç sencer."""
        if not self.source_image:
            raise ValueError("No hi ha cap imatge carregada.")

        img = self.source_image.copy()

        # Aplicar mode de color / escala de grisos
        if config.color_mode == "grayscale":
            img = img.convert("L").convert("RGB")

        orig_w, orig_h = img.size

        if config.fit_mode == "stretch":
            scaled_img = img.resize((target_w, target_h), Image.Resampling.LANCZOS)
            canvas = scaled_img

        elif config.fit_mode == "fill":
            # Retallar l'excedent (omple tot el llenç sense deixar marges blancs)
            scale = max(target_w / orig_w, target_h / orig_h)
            new_w = round(orig_w * scale)
            new_h = round(orig_h * scale)
            scaled = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

            crop_x = (new_w - target_w) // 2
            crop_y = (new_h - target_h) // 2
            canvas = scaled.crop((crop_x, crop_y, crop_x + target_w, crop_y + target_h))

        else: # "fit" - Mantenir proporcions amb marges
            scale = min(target_w / orig_w, target_h / orig_h)
            new_w = round(orig_w * scale)
            new_h = round(orig_h * scale)
            scaled = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

            canvas = Image.new("RGB", (target_w, target_h), config.background_color)
            offset_x = (target_w - new_w) // 2
            offset_y = (target_h - new_h) // 2
            canvas.paste(scaled, (offset_x, offset_y))

        return canvas

    def generate_tiles(self, config: PosterConfig, progress_callback=None) -> List[Image.Image]:
        """Divideix la imatge en rajoles (tiles) que corresponen a cada full A4."""
        sheet_w, sheet_h = config.sheet_size_px
        total_w = config.cols * sheet_w
        total_h = config.rows * sheet_h

        # Crear el llenç complet a la resolució objectiu
        canvas = self._prepare_canvas(config, total_w, total_h)

        tiles: List[Image.Image] = []
        total_sheets = config.total_sheets

        for r in range(config.rows):
            for c in range(config.cols):
                box = (c * sheet_w, r * sheet_h, (c + 1) * sheet_w, (r + 1) * sheet_h)
                tile = canvas.crop(box)

                # Dibuixar marques de tall o numeració si està activat
                if config.add_cut_marks or config.add_page_numbers:
                    self._draw_sheet_decorations(tile, r, c, config)

                tiles.append(tile)

                if progress_callback:
                    current_idx = len(tiles)
                    progress_callback(current_idx, total_sheets)

        return tiles

    def _draw_sheet_decorations(self, tile: Image.Image, r: int, c: int, config: PosterConfig):
        """Afegeix marques de tall, línies de solapament i números de full."""
        draw = ImageDraw.Draw(tile)
        w, h = tile.size
        page_num = r * config.cols + c + 1
        total_pages = config.total_sheets

        # 1. Marques de tall (corner marks)
        if config.add_cut_marks:
            mark_len = int(w * 0.02) # ~2% de l'amplada
            mark_color = (180, 180, 180)
            line_w = max(1, int(config.dpi / 150))

            # Cantonada superior esquerra
            draw.line([(0, 0), (mark_len, 0)], fill=mark_color, width=line_w)
            draw.line([(0, 0), (0, mark_len)], fill=mark_color, width=line_w)

            # Cantonada superior dreta
            draw.line([(w - mark_len, 0), (w, 0)], fill=mark_color, width=line_w)
            draw.line([(w - 1, 0), (w - 1, mark_len)], fill=mark_color, width=line_w)

            # Cantonada inferior esquerra
            draw.line([(0, h - 1), (mark_len, h - 1)], fill=mark_color, width=line_w)
            draw.line([(0, h - mark_len), (0, h - 1)], fill=mark_color, width=line_w)

            # Cantonada inferior dreta
            draw.line([(w - mark_len, h - 1), (w, h - 1)], fill=mark_color, width=line_w)
            draw.line([(w - 1, h - mark_len), (w - 1, h - 1)], fill=mark_color, width=line_w)

        # 2. Solapament si està configurat (> 0 mm)
        if config.margin_overlap_mm > 0:
            overlap_px = round(config.margin_overlap_mm / 25.4 * config.dpi)
            guide_color = (200, 200, 200)
            dash_w = max(1, int(config.dpi / 200))

            # Si no és la darrera columna, mostrar línia de solapament dreta
            if c < config.cols - 1:
                x = w - overlap_px
                for y in range(0, h, 20):
                    draw.line([(x, y), (x, min(y + 10, h))], fill=guide_color, width=dash_w)

            # Si no és la darrera fila, mostrar línia de solapament inferior
            if r < config.rows - 1:
                y = h - overlap_px
                for x in range(0, w, 20):
                    draw.line([(x, y), (min(x + 10, w), y)], fill=guide_color, width=dash_w)

        # 3. Numeració de full
        if config.add_page_numbers:
            label = f"Full {page_num}/{total_pages} (Fila {r+1}, Col {c+1})"
            font_size = max(14, int(config.dpi / 18))
            try:
                # Intentar carregar una font TrueType estàndard del sistema
                font = ImageFont.truetype("arial.ttf", font_size)
            except Exception:
                try:
                    font = ImageFont.truetype("DejaVuSans.ttf", font_size)
                except Exception:
                    font = ImageFont.load_default()

            # Posicionar al marge inferior esquerre
            text_x = int(w * 0.03)
            text_y = int(h - (h * 0.03) - font_size)

            # Fons semi-transparent o text amb contrast
            draw.text((text_x + 1, text_y + 1), label, fill=(255, 255, 255), font=font)
            draw.text((text_x, text_y), label, fill=(100, 100, 100), font=font)

    def export_pdf(self, output_path: str, config: PosterConfig, progress_callback=None) -> str:
        """Genera el document PDF de múltiples pàgines A4 llest per imprimir."""
        tiles = self.generate_tiles(config, progress_callback)
        if not tiles:
            raise ValueError("No s'ha pogut generar cap full.")

        # Guardar en PDF amb resolució DPI especificada
        tiles[0].save(
            output_path,
            "PDF",
            resolution=float(config.dpi),
            save_all=True,
            append_images=tiles[1:]
        )
        return output_path

    def export_images(self, output_folder: str, config: PosterConfig, format="PNG", progress_callback=None) -> List[str]:
        """Exporta cada full com a fitxer d'imatge separat (PNG o JPG)."""
        tiles = self.generate_tiles(config, progress_callback)
        os.makedirs(output_folder, exist_ok=True)
        paths = []
        for i, tile in enumerate(tiles):
            filename = f"A4_Full_{i+1:02d}_Fila{(i//config.cols)+1}_Col{(i%config.cols)+1}.{format.lower()}"
            out_p = os.path.join(output_folder, filename)
            tile.save(out_p, format=format)
            paths.append(out_p)
        return paths

    def generate_preview_image(self, config: PosterConfig, max_preview_dim: int = 900) -> Image.Image:
        """
        Genera una versió ràpida del pòster amb la graella de fulls A4 superposada
        per a la vista prèvia en temps real a la interfície d'usuari.
        """
        if not self.source_image:
            raise ValueError("No hi ha cap imatge carregada.")

        # Calcular mida de previsualització preservant la proporció del pòster
        tot_w_mm, tot_h_mm = config.total_size_mm
        aspect = tot_w_mm / tot_h_mm

        if aspect >= 1.0:
            preview_w = max_preview_dim
            preview_h = round(preview_w / aspect)
        else:
            preview_h = max_preview_dim
            preview_w = round(preview_h * aspect)

        # Crear el llenç de previsualització
        preview_canvas = self._prepare_canvas(config, preview_w, preview_h)
        draw = ImageDraw.Draw(preview_canvas)

        # Dibuixar la graella dels fulls A4
        col_w = preview_w / config.cols
        row_h = preview_h / config.rows

        # Font per al número de full a la previsualització
        font_size = max(12, int(min(col_w, row_h) * 0.12))
        try:
            font = ImageFont.truetype("arial.ttf", font_size)
        except Exception:
            font = ImageFont.load_default()

        # Dibuixar les línies de la quadrícula i les etiquetes
        grid_color = (239, 68, 68)   # Vermell suau d'atenció
        badge_bg = (30, 41, 59, 210)  # Fons fosc per al badge de pàgina

        for r in range(config.rows):
            for c in range(config.cols):
                x1 = int(c * col_w)
                y1 = int(r * row_h)
                x2 = int((c + 1) * col_w) - 1
                y2 = int((r + 1) * row_h) - 1

                # Marc de cada full A4
                draw.rectangle([x1, y1, x2, y2], outline=grid_color, width=2)

                # Etiqueta al centre de cada full A4
                sheet_idx = r * config.cols + c + 1
                badge_text = f"Full {sheet_idx}"
                sub_text = f"F{r+1}, C{c+1}"

                cx = (x1 + x2) // 2
                cy = (y1 + y2) // 2

                # Caixa per a l'etiqueta
                bw = int(len(badge_text) * (font_size * 0.7) + 16)
                bh = int(font_size * 2.2)
                draw.rectangle([cx - bw // 2, cy - bh // 2, cx + bw // 2, cy + bh // 2], fill=(255, 255, 255), outline=grid_color, width=1)
                
                # Text central
                draw.text((cx - bw // 2 + 8, cy - bh // 2 + 3), badge_text, fill=(30, 41, 59), font=font)

        return preview_canvas
