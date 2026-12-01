"""
Aplicació d'escriptori FotoPoster A4:
Permet imprimir qualsevol imatge dividida en tants fulls A4 com es vulgui,
amb opcions de color/escala de grisos, orientació (retrat/landscape),
ajustaments de marge, marques de tall, vista prèvia interactiva i exportació a PDF.
"""

import sys
import os
import threading
import tempfile
import tkinter as tk
from tkinter import ttk, filedialog, messagebox
from typing import Optional, List
from PIL import Image, ImageTk, ImageDraw

# Assegurar alta definició (DPI awareness) en pantalles modernes de Windows
if sys.platform == "win32":
    try:
        import ctypes
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        pass

# Afegir directori actual a sys.path per importar el processador
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from poster_processor import PosterProcessor, PosterConfig


class FotoPosterApp(tk.Tk):
    def __init__(self):
        super().__init__()

        self.title("FotoPoster A4 — Imprimeix en Múltiples Fulls A4")
        self.geometry("1240x820")
        self.minsize(980, 680)

        # Configurar estil i colors
        self.setup_styles()

        # Estat de l'aplicació
        self.processor: Optional[PosterProcessor] = None
        self.poster_config = PosterConfig()
        self.current_preview_mode = "grid"  # "grid" o "single"
        self.current_single_page = 0
        self.rendered_tiles: List[Image.Image] = []
        self._preview_photo_ref = None  # Evitar que el garbage collector esborri la imatge
        self._is_processing = False

        # Construir la interfície
        self.create_menu()
        self.create_widgets()

        # Dreceres de teclat
        self.bind("<Control-o>", lambda e: self.on_load_image())
        self.bind("<Control-s>", lambda e: self.on_save_pdf())
        self.bind("<Control-p>", lambda e: self.on_print_direct())

        # Actualitzar vista inicial
        self.update_dimensions_label()
        self.render_empty_preview()

    def setup_styles(self):
        """Defineix l'estil visual modern de l'aplicació."""
        self.style = ttk.Style()
        try:
            self.style.theme_use("clam")
        except Exception:
            pass

        # Paleta de colors
        self.colors = {
            "bg": "#f8fafc",
            "sidebar_bg": "#f1f5f9",
            "card_bg": "#ffffff",
            "primary": "#2563eb",
            "primary_hover": "#1d4ed8",
            "accent": "#0ea5e9",
            "success": "#16a34a",
            "danger": "#ef4444",
            "text": "#0f172a",
            "text_muted": "#64748b",
            "border": "#e2e8f0"
        }

        self.configure(bg=self.colors["bg"])

        self.style.configure(".", background=self.colors["bg"], foreground=self.colors["text"], font=("Segoe UI", 10))
        self.style.configure("TFrame", background=self.colors["bg"])
        self.style.configure("Sidebar.TFrame", background=self.colors["sidebar_bg"])
        self.style.configure("Card.TFrame", background=self.colors["card_bg"], relief="solid", borderwidth=1)

        self.style.configure("Header.TLabel", font=("Segoe UI", 13, "bold"), foreground=self.colors["text"])
        self.style.configure("SubHeader.TLabel", font=("Segoe UI", 9), foreground=self.colors["text_muted"])
        self.style.configure("Section.TLabel", font=("Segoe UI", 10, "bold"), foreground=self.colors["primary"])
        self.style.configure("Badge.TLabel", font=("Segoe UI", 11, "bold"), foreground=self.colors["primary"])

        self.style.configure("Primary.TButton", font=("Segoe UI", 10, "bold"), padding=8)
        self.style.configure("Success.TButton", font=("Segoe UI", 10, "bold"), padding=8)
        self.style.configure("Small.TButton", font=("Segoe UI", 9), padding=3)

    def create_menu(self):
        """Crea la barra de menú superior de l'aplicació."""
        menubar = tk.Menu(self)

        # Menú Fitxer
        file_menu = tk.Menu(menubar, tearoff=0)
        file_menu.add_command(label="📁 Obrir imatge... (Ctrl+O)", command=self.on_load_image)
        file_menu.add_separator()
        file_menu.add_command(label="💾 Desar com a PDF... (Ctrl+S)", command=self.on_save_pdf)
        file_menu.add_command(label="🖨️ Imprimir a impressora... (Ctrl+P)", command=self.on_print_direct)
        file_menu.add_command(label="🖼️ Exportar fulls com a imatges...", command=self.on_export_images)
        file_menu.add_separator()
        file_menu.add_command(label="❌ Sortir", command=self.quit)
        menubar.add_cascade(label="Fitxer", menu=file_menu)

        # Menú Fulls i Distribució
        sheets_menu = tk.Menu(menubar, tearoff=0)
        sheets_menu.add_command(label="1 full (1x1)", command=lambda: self.set_preset(1, 1))
        sheets_menu.add_command(label="2 fulls (2 horitzontal x 1)", command=lambda: self.set_preset(2, 1))
        sheets_menu.add_command(label="2 fulls (1 x 2 vertical)", command=lambda: self.set_preset(1, 2))
        sheets_menu.add_command(label="4 fulls (2x2 quadrat)", command=lambda: self.set_preset(2, 2))
        sheets_menu.add_command(label="6 fulls (3x2 horitzontal)", command=lambda: self.set_preset(3, 2))
        sheets_menu.add_command(label="6 fulls (2x3 vertical)", command=lambda: self.set_preset(2, 3))
        sheets_menu.add_command(label="9 fulls (3x3 quadrat)", command=lambda: self.set_preset(3, 3))
        sheets_menu.add_command(label="12 fulls (4x3 gran)", command=lambda: self.set_preset(4, 3))
        sheets_menu.add_command(label="16 fulls (4x4 mural)", command=lambda: self.set_preset(4, 4))
        menubar.add_cascade(label="Fulls A4", menu=sheets_menu)

        # Menú Color
        color_menu = tk.Menu(menubar, tearoff=0)
        self.menu_color_var = tk.StringVar(value="color")
        color_menu.add_radiobutton(label="🌈 Color (Original)", value="color", variable=self.menu_color_var, command=lambda: self.set_color_from_menu("color"))
        color_menu.add_radiobutton(label="⚪⚫ Escala de grisos (B&N)", value="grayscale", variable=self.menu_color_var, command=lambda: self.set_color_from_menu("grayscale"))
        menubar.add_cascade(label="Color", menu=color_menu)

        # Menú Orientació
        orient_menu = tk.Menu(menubar, tearoff=0)
        self.menu_orient_var = tk.StringVar(value="portrait")
        orient_menu.add_radiobutton(label="📄 Retrat (Vertical - 210 x 297 mm)", value="portrait", variable=self.menu_orient_var, command=lambda: self.set_orient_from_menu("portrait"))
        orient_menu.add_radiobutton(label="📑 Apaïsat (Horitzontal - 297 x 210 mm)", value="landscape", variable=self.menu_orient_var, command=lambda: self.set_orient_from_menu("landscape"))
        menubar.add_cascade(label="Orientació", menu=orient_menu)

        # Menú Ajuda
        help_menu = tk.Menu(menubar, tearoff=0)
        help_menu.add_command(label="ℹ️ Consells per muntar el pòster", command=self.show_mounting_tips)
        help_menu.add_command(label="💡 Quant a FotoPoster A4", command=self.show_about)
        menubar.add_cascade(label="Ajuda", menu=help_menu)

        self.configure(menu=menubar)

    def create_widgets(self):
        """Crea l'estructura visual principal: Panell de controls i Visualitzador."""
        main_container = ttk.Frame(self)
        main_container.pack(fill=tk.BOTH, expand=True)

        # -------------------------------------------------------------
        # PANELL ESQUERRA: CONTROLS I CONFIGURACIÓ
        # -------------------------------------------------------------
        sidebar = ttk.Frame(main_container, width=370, style="Sidebar.TFrame", padding=(16, 16))
        sidebar.pack(side=tk.LEFT, fill=tk.Y, padx=0, pady=0)
        sidebar.pack_propagate(False)

        # Per admetre pantalles petites: Canvas amb scrollbar per als controls
        sidebar_canvas = tk.Canvas(sidebar, bg=self.colors["sidebar_bg"], highlightthickness=0)
        sidebar_scroll = ttk.Scrollbar(sidebar, orient="vertical", command=sidebar_canvas.yview)
        self.scroll_content = ttk.Frame(sidebar_canvas, style="Sidebar.TFrame")

        self.scroll_content.bind(
            "<Configure>",
            lambda e: sidebar_canvas.configure(scrollregion=sidebar_canvas.bbox("all"))
        )
        sidebar_canvas.create_window((0, 0), window=self.scroll_content, anchor="nw", width=340)
        sidebar_canvas.configure(yscrollcommand=sidebar_scroll.set)

        sidebar_canvas.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        sidebar_scroll.pack(side=tk.RIGHT, fill=tk.Y)

        # 1. Targeta: Selecció d'Imatge
        img_card = self.create_card(self.scroll_content, "1. IMATGE")
        btn_load = ttk.Button(img_card, text="📁 Carregar imatge...", style="Primary.TButton", command=self.on_load_image)
        btn_load.pack(fill=tk.X, pady=(4, 6))

        self.lbl_img_info = ttk.Label(img_card, text="Cap imatge seleccionada", style="SubHeader.TLabel", wraplength=310)
        self.lbl_img_info.pack(anchor="w")

        # 2. Targeta: Nombre de Fulls A4 (Menú de l'app)
        sheets_card = self.create_card(self.scroll_content, "2. DISTRIBUCIÓ DE FULLS A4")

        grid_frame = ttk.Frame(sheets_card)
        grid_frame.pack(fill=tk.X, pady=4)

        # Spinbox Columnes (Horitzontal)
        ttk.Label(grid_frame, text="Columnes (Horiz.):").grid(row=0, column=0, sticky="w", pady=4)
        self.var_cols = tk.IntVar(value=2)
        sp_cols = ttk.Spinbox(grid_frame, from_=1, to=20, textvariable=self.var_cols, width=6, command=self.on_grid_change)
        sp_cols.grid(row=0, column=1, sticky="e", padx=(10, 0), pady=4)
        sp_cols.bind("<KeyRelease>", lambda e: self.on_grid_change())

        # Spinbox Files (Vertical)
        ttk.Label(grid_frame, text="Files (Vert.):").grid(row=1, column=0, sticky="w", pady=4)
        self.var_rows = tk.IntVar(value=2)
        sp_rows = ttk.Spinbox(grid_frame, from_=1, to=20, textvariable=self.var_rows, width=6, command=self.on_grid_change)
        sp_rows.grid(row=1, column=1, sticky="e", padx=(10, 0), pady=4)
        sp_rows.bind("<KeyRelease>", lambda e: self.on_grid_change())

        # Presets ràpids
        presets_frame = ttk.Frame(sheets_card)
        presets_frame.pack(fill=tk.X, pady=(6, 4))
        presets = [("1x1 (1)", 1, 1), ("2x1 (2)", 2, 1), ("2x2 (4)", 2, 2), ("3x2 (6)", 3, 2), ("3x3 (9)", 3, 3), ("4x3 (12)", 4, 3)]
        for i, (p_lbl, c, r) in enumerate(presets):
            btn = ttk.Button(presets_frame, text=p_lbl, style="Small.TButton", width=8,
                             command=lambda cc=c, rr=r: self.set_preset(cc, rr))
            btn.grid(row=i//3, column=i%3, padx=2, pady=2, sticky="ew")

        # Indicador de total de fulls i dimensions
        self.lbl_total_sheets = ttk.Label(sheets_card, text="Total: 4 fulls A4", style="Badge.TLabel")
        self.lbl_total_sheets.pack(anchor="w", pady=(8, 2))
        self.lbl_dimensions = ttk.Label(sheets_card, text="Dimensions: 42.0 × 59.4 cm", style="SubHeader.TLabel")
        self.lbl_dimensions.pack(anchor="w")

        # 3. Targeta: Color o Escala de Grisos
        color_card = self.create_card(self.scroll_content, "3. COLOR")
        self.var_color = tk.StringVar(value="color")

        rb_col1 = ttk.Radiobutton(color_card, text="🌈 Color (Original)", value="color", variable=self.var_color, command=self.on_color_change)
        rb_col1.pack(anchor="w", pady=2)
        rb_col2 = ttk.Radiobutton(color_card, text="⚪⚫ Escala de grisos (B&N)", value="grayscale", variable=self.var_color, command=self.on_color_change)
        rb_col2.pack(anchor="w", pady=2)

        # 4. Targeta: Orientació del Full
        orient_card = self.create_card(self.scroll_content, "4. ORIENTACIÓ DEL FULL")
        self.var_orient = tk.StringVar(value="portrait")

        rb_or1 = ttk.Radiobutton(orient_card, text="📄 Retrat (Vertical - 210 × 297 mm)", value="portrait", variable=self.var_orient, command=self.on_orient_change)
        rb_or1.pack(anchor="w", pady=2)
        rb_or2 = ttk.Radiobutton(orient_card, text="📑 Apaïsat (Horitzontal - 297 × 210 mm)", value="landscape", variable=self.var_orient, command=self.on_orient_change)
        rb_or2.pack(anchor="w", pady=2)

        # 5. Targeta: Ajust i Opcions de Muntatge
        options_card = self.create_card(self.scroll_content, "5. AJUST I GUIA DE MUNTATGE")

        ttk.Label(options_card, text="Mode d'ajust:").pack(anchor="w", pady=(0, 2))
        self.var_fit = tk.StringVar(value="fill")
        cb_fit = ttk.Combobox(options_card, textvariable=self.var_fit, state="readonly", values=[
            ("Ajustar per omplir (Sense vores)", "fill"),
            ("Encaixar sencera (Conserva tot)", "fit"),
            ("Estirar per cobrir", "stretch")
        ])
        cb_fit.set("Ajustar per omplir (Sense vores)")
        cb_fit.pack(fill=tk.X, pady=(0, 8))
        cb_fit.bind("<<ComboboxSelected>>", self.on_fit_change)

        self.var_cut_marks = tk.BooleanVar(value=True)
        chk_marks = ttk.Checkbutton(options_card, text="Marques de tall a les cantonades", variable=self.var_cut_marks, command=self.on_option_change)
        chk_marks.pack(anchor="w", pady=2)

        self.var_page_nums = tk.BooleanVar(value=True)
        chk_nums = ttk.Checkbutton(options_card, text="Numeració de cada full (ex: Full 1/4)", variable=self.var_page_nums, command=self.on_option_change)
        chk_nums.pack(anchor="w", pady=2)

        # Marge de solapament
        overlap_f = ttk.Frame(options_card)
        overlap_f.pack(fill=tk.X, pady=(6, 2))
        ttk.Label(overlap_f, text="Solapament (enganxar):").pack(side=tk.LEFT)
        self.var_overlap = tk.StringVar(value="0 mm")
        cb_overlap = ttk.Combobox(overlap_f, textvariable=self.var_overlap, width=8, state="readonly", values=["0 mm", "5 mm", "10 mm", "15 mm"])
        cb_overlap.pack(side=tk.RIGHT)
        cb_overlap.bind("<<ComboboxSelected>>", self.on_overlap_change)

        # Qualitat DPI
        dpi_f = ttk.Frame(options_card)
        dpi_f.pack(fill=tk.X, pady=(6, 2))
        ttk.Label(dpi_f, text="Qualitat PDF:").pack(side=tk.LEFT)
        self.var_dpi = tk.StringVar(value="300 DPI")
        cb_dpi = ttk.Combobox(dpi_f, textvariable=self.var_dpi, width=8, state="readonly", values=["300 DPI", "150 DPI"])
        cb_dpi.pack(side=tk.RIGHT)
        cb_dpi.bind("<<ComboboxSelected>>", self.on_dpi_change)

        # 6. Targeta: Accions d'Impressió i Exportació
        action_card = self.create_card(self.scroll_content, "6. IMPRESSIÓ I EXPORTACIÓ")

        self.btn_save_pdf = ttk.Button(action_card, text="💾 Desar com a PDF (Llest per imprimir)", style="Primary.TButton", command=self.on_save_pdf)
        self.btn_save_pdf.pack(fill=tk.X, pady=4)

        self.btn_print_direct = ttk.Button(action_card, text="🖨️ Imprimir / Obrir per imprimir", command=self.on_print_direct)
        self.btn_print_direct.pack(fill=tk.X, pady=4)

        btn_export_imgs = ttk.Button(action_card, text="🖼️ Exportar fulls com a PNG...", command=self.on_export_images)
        btn_export_imgs.pack(fill=tk.X, pady=4)

        # Barra de progrés
        self.prog_bar = ttk.Progressbar(action_card, mode="determinate")
        self.lbl_progress = ttk.Label(action_card, text="", style="SubHeader.TLabel")

        # -------------------------------------------------------------
        # PANELL CENTRAL / DRETA: PREVISUALITZACIÓ
        # -------------------------------------------------------------
        preview_panel = ttk.Frame(main_container, padding=(16, 16))
        preview_panel.pack(side=tk.RIGHT, fill=tk.BOTH, expand=True)

        # Capçalera de previsualització
        prev_header = ttk.Frame(preview_panel)
        prev_header.pack(fill=tk.X, pady=(0, 10))

        ttk.Label(prev_header, text="VISTA PRÈVIA EN TEMPS REAL", style="Header.TLabel").pack(side=tk.LEFT)

        # Botons per alternar entre "Mural Complet" i "Full Individual"
        nav_frame = ttk.Frame(prev_header)
        nav_frame.pack(side=tk.RIGHT)

        self.btn_mode_grid = ttk.Button(nav_frame, text="🗺️ Graella Completa", style="Small.TButton", command=lambda: self.set_preview_mode("grid"))
        self.btn_mode_grid.pack(side=tk.LEFT, padx=2)

        self.btn_mode_single = ttk.Button(nav_frame, text="📄 Full Individual", style="Small.TButton", command=lambda: self.set_preview_mode("single"))
        self.btn_mode_single.pack(side=tk.LEFT, padx=2)

        # Sub-controls de pàgina individual
        self.single_nav_frame = ttk.Frame(prev_header)
        self.btn_prev_page = ttk.Button(self.single_nav_frame, text="◀", width=3, style="Small.TButton", command=self.prev_page)
        self.btn_prev_page.pack(side=tk.LEFT, padx=2)
        self.lbl_single_page_info = ttk.Label(self.single_nav_frame, text="Full 1 de 4", font=("Segoe UI", 9, "bold"))
        self.lbl_single_page_info.pack(side=tk.LEFT, padx=4)
        self.btn_next_page = ttk.Button(self.single_nav_frame, text="▶", width=3, style="Small.TButton", command=self.next_page)
        self.btn_next_page.pack(side=tk.LEFT, padx=2)

        # Canvas de dibuix de la previsualització
        canvas_card = ttk.Frame(preview_panel, style="Card.TFrame", padding=4)
        canvas_card.pack(fill=tk.BOTH, expand=True)

        self.preview_canvas = tk.Canvas(canvas_card, bg="#1e293b", highlightthickness=0)
        self.preview_canvas.pack(fill=tk.BOTH, expand=True)
        self.preview_canvas.bind("<Configure>", lambda e: self.schedule_update_preview())

        # Barra d'estat inferior
        self.status_bar = ttk.Label(preview_panel, text="A punt. Carrega una imatge per començar.", style="SubHeader.TLabel")
        self.status_bar.pack(anchor="w", pady=(8, 0))

    def create_card(self, parent, title: str) -> ttk.Frame:
        """Crea un contenidor estil targeta amb un títol de secció."""
        card = ttk.Frame(parent, style="Card.TFrame", padding=(12, 10))
        card.pack(fill=tk.X, pady=(0, 12))
        ttk.Label(card, text=title, style="Section.TLabel").pack(anchor="w", pady=(0, 6))
        return card

    # -----------------------------------------------------------------
    # CONTROLADORS D'ESDEVENIMENTS I CANVIS DE CONFIGURACIÓ
    # -----------------------------------------------------------------
    def set_preset(self, cols: int, rows: int):
        self.var_cols.set(cols)
        self.var_rows.set(rows)
        self.on_grid_change()

    def set_color_from_menu(self, color_mode: str):
        self.var_color.set(color_mode)
        self.on_color_change()

    def set_orient_from_menu(self, orientation: str):
        self.var_orient.set(orientation)
        self.on_orient_change()

    def on_grid_change(self):
        try:
            cols = max(1, self.var_cols.get())
            rows = max(1, self.var_rows.get())
        except Exception:
            return
        self.poster_config.cols = cols
        self.poster_config.rows = rows
        self.current_single_page = min(self.current_single_page, self.poster_config.total_sheets - 1)
        self.update_dimensions_label()
        self.schedule_update_preview()

    def on_color_change(self):
        mode = self.var_color.get()
        self.menu_color_var.set(mode)
        self.poster_config.color_mode = mode
        self.schedule_update_preview()

    def on_orient_change(self):
        orient = self.var_orient.get()
        self.menu_orient_var.set(orient)
        self.poster_config.orientation = orient
        self.update_dimensions_label()
        self.schedule_update_preview()

    def on_fit_change(self, event=None):
        val = self.var_fit.get()
        if "omplir" in val.lower():
            self.poster_config.fit_mode = "fill"
        elif "estirar" in val.lower():
            self.poster_config.fit_mode = "stretch"
        else:
            self.poster_config.fit_mode = "fit"
        self.schedule_update_preview()

    def on_option_change(self):
        self.poster_config.add_cut_marks = self.var_cut_marks.get()
        self.poster_config.add_page_numbers = self.var_page_nums.get()
        self.schedule_update_preview()

    def on_overlap_change(self, event=None):
        val = self.var_overlap.get().replace("mm", "").strip()
        try:
            self.poster_config.margin_overlap_mm = float(val)
        except Exception:
            self.poster_config.margin_overlap_mm = 0.0
        self.schedule_update_preview()

    def on_dpi_change(self, event=None):
        val = self.var_dpi.get().replace("DPI", "").strip()
        try:
            self.poster_config.dpi = int(val)
        except Exception:
            self.poster_config.dpi = 300

    def update_dimensions_label(self):
        """Actualitza les etiquetes de nombre de fulls i dimensions en centímetres."""
        total = self.poster_config.total_sheets
        self.lbl_total_sheets.config(text=f"Total: {total} full{'s' if total > 1 else ''} A4 ({self.poster_config.cols} col × {self.poster_config.rows} fil)")

        w_cm, h_cm = self.poster_config.total_size_cm
        orient_txt = "Vertical (Retrat)" if self.poster_config.orientation == "portrait" else "Horitzontal (Apaïsat)"
        self.lbl_dimensions.config(text=f"Mida pòster: {w_cm:.1f} × {h_cm:.1f} cm\nOrientació full: {orient_txt}")

        if self.current_preview_mode == "single":
            self.lbl_single_page_info.config(text=f"Full {self.current_single_page + 1} de {total}")

    def set_preview_mode(self, mode: str):
        self.current_preview_mode = mode
        if mode == "single":
            self.single_nav_frame.pack(side=tk.RIGHT, padx=8)
            self.lbl_single_page_info.config(text=f"Full {self.current_single_page + 1} de {self.poster_config.total_sheets}")
        else:
            self.single_nav_frame.pack_forget()
        self.schedule_update_preview()

    def prev_page(self):
        if self.current_single_page > 0:
            self.current_single_page -= 1
            self.update_dimensions_label()
            self.schedule_update_preview()

    def next_page(self):
        if self.current_single_page < self.poster_config.total_sheets - 1:
            self.current_single_page += 1
            self.update_dimensions_label()
            self.schedule_update_preview()

    # -----------------------------------------------------------------
    # GESTIÓ D'IMATGES I PREVISUALITZACIÓ
    # -----------------------------------------------------------------
    def on_load_image(self):
        """Obre el diàleg per seleccionar una imatge."""
        path = filedialog.askopenfilename(
            title="Selecciona la imatge a imprimir",
            filetypes=[
                ("Imatges compatibles", "*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.tiff;*.gif"),
                ("Tots els fitxers", "*.*")
            ]
        )
        if not path:
            return

        try:
            self.processor = PosterProcessor(path)
            orig_w, orig_h = self.processor.get_source_dimensions()
            file_mb = os.path.getsize(path) / (1024 * 1024)
            filename = os.path.basename(path)

            self.lbl_img_info.config(
                text=f"📄 {filename}\n📐 {orig_w} × {orig_h} px ({file_mb:.1f} MB)",
                foreground=self.colors["text"]
            )
            self.status_bar.config(text=f"Imatge carregada correctament: {filename}")
            self.current_single_page = 0
            self.schedule_update_preview()

        except Exception as e:
            messagebox.showerror("Error en carregar la imatge", f"No s'ha pogut obrir el fitxer:\n{str(e)}")

    def render_empty_preview(self):
        """Dibuixa una pantalla inicial indicativa al canvas quan no hi ha imatge."""
        self.preview_canvas.delete("all")
        cw = self.preview_canvas.winfo_width()
        ch = self.preview_canvas.winfo_height()
        if cw < 50 or ch < 50:
            cw, ch = 650, 500

        self.preview_canvas.create_text(
            cw // 2, ch // 2 - 25,
            text="🖼️ Cap imatge carregada",
            fill="#94a3b8", font=("Segoe UI", 16, "bold")
        )
        self.preview_canvas.create_text(
            cw // 2, ch // 2 + 15,
            text="Fes clic a 'Carregar imatge...' al menú de l'esquerra\nper veure la divisió en fulls A4",
            fill="#64748b", font=("Segoe UI", 11), justify="center"
        )

    _update_timer = None

    def schedule_update_preview(self):
        """Debounce per evitar recalcular la previsualització excessivament."""
        if self._update_timer:
            self.after_cancel(self._update_timer)
        self._update_timer = self.after(50, self.update_preview)

    def update_preview(self):
        """Dibuixa la vista prèvia al Canvas segons el mode actual."""
        if not self.processor or not self.processor.is_loaded():
            self.render_empty_preview()
            return

        cw = self.preview_canvas.winfo_width()
        ch = self.preview_canvas.winfo_height()
        if cw < 50 or ch < 50:
            return

        pad = 20
        avail_w = max(50, cw - pad * 2)
        avail_h = max(50, ch - pad * 2)

        try:
            if self.current_preview_mode == "grid":
                # Vista de graella sencera (Mural complet)
                preview_pil = self.processor.generate_preview_image(self.poster_config, max_preview_dim=max(avail_w, avail_h))
            else:
                # Vista de full individual
                # Generem a resolució moderada per a la previsualització
                prev_cfg = PosterConfig(
                    cols=self.poster_config.cols,
                    rows=self.poster_config.rows,
                    orientation=self.poster_config.orientation,
                    color_mode=self.poster_config.color_mode,
                    fit_mode=self.poster_config.fit_mode,
                    dpi=120,
                    margin_overlap_mm=self.poster_config.margin_overlap_mm,
                    add_cut_marks=self.poster_config.add_cut_marks,
                    add_page_numbers=self.poster_config.add_page_numbers
                )
                tiles = self.processor.generate_tiles(prev_cfg)
                idx = min(self.current_single_page, len(tiles) - 1)
                preview_pil = tiles[idx]

            # Redimensionar la imatge perquè càpiga exactament al canvas disponible
            pw, ph = preview_pil.size
            scale = min(avail_w / pw, avail_h / ph)
            disp_w = max(1, round(pw * scale))
            disp_h = max(1, round(ph * scale))
            disp_pil = preview_pil.resize((disp_w, disp_h), Image.Resampling.BILINEAR)

            self._preview_photo_ref = ImageTk.PhotoImage(disp_pil)

            self.preview_canvas.delete("all")
            # Fons amb ombra darrere del full
            cx = cw // 2
            cy = ch // 2
            x1 = cx - disp_w // 2
            y1 = cy - disp_h // 2
            x2 = x1 + disp_w
            y2 = y1 + disp_h

            self.preview_canvas.create_rectangle(x1 + 4, y1 + 4, x2 + 4, y2 + 4, fill="#0f172a", outline="")
            self.preview_canvas.create_image(cx, cy, image=self._preview_photo_ref)

            status_msg = f"Graella: {self.poster_config.cols} cols × {self.poster_config.rows} files ({self.poster_config.total_sheets} fulls A4) | Mode: {self.poster_config.color_mode.capitalize()} | {self.poster_config.orientation.capitalize()}"
            self.status_bar.config(text=status_msg)

        except Exception as e:
            self.status_bar.config(text=f"Error en generar previsualització: {str(e)}")

    # -----------------------------------------------------------------
    # ACCIONS D'EXPORTACIÓ I IMPRESSIÓ
    # -----------------------------------------------------------------
    def set_processing_state(self, processing: bool, text: str = ""):
        self._is_processing = processing
        if processing:
            self.btn_save_pdf.config(state="disabled")
            self.btn_print_direct.config(state="disabled")
            self.prog_bar.pack(fill=tk.X, pady=(6, 2))
            self.lbl_progress.pack(anchor="w")
            self.lbl_progress.config(text=text)
            self.prog_bar["value"] = 0
        else:
            self.btn_save_pdf.config(state="normal")
            self.btn_print_direct.config(state="normal")
            self.prog_bar.pack_forget()
            self.lbl_progress.pack_forget()

    def on_save_pdf(self):
        """Genera el document PDF de múltiples pàgines i el guarda on l'usuari triï."""
        if not self.processor or not self.processor.is_loaded():
            messagebox.showwarning("Atenció", "Primer cal carregar una imatge.")
            return

        output_path = filedialog.asksaveasfilename(
            title="Desar pòster com a PDF",
            defaultextension=".pdf",
            filetypes=[("Fitxer PDF", "*.pdf")]
        )
        if not output_path:
            return

        def task():
            try:
                self.set_processing_state(True, "Generant fulls A4 a 300 DPI...")
                total = self.poster_config.total_sheets

                def progress(cur, tot):
                    pct = int((cur / tot) * 100)
                    self.prog_bar["value"] = pct
                    self.lbl_progress.config(text=f"Processant full {cur} de {tot} ({pct}%)...")

                self.processor.export_pdf(output_path, self.poster_config, progress_callback=progress)

                self.set_processing_state(False)
                resp = messagebox.askyesno(
                    "PDF Creat amb èxit!",
                    f"S'ha generat correctament el fitxer amb {total} fulls A4:\n{output_path}\n\nVols obrir-lo ara per revisar-lo o imprimir-lo?"
                )
                if resp:
                    os.startfile(output_path)
            except Exception as e:
                self.set_processing_state(False)
                messagebox.showerror("Error en generar el PDF", f"S'ha produït un error:\n{str(e)}")

        threading.Thread(target=task, daemon=True).start()

    def on_print_direct(self):
        """Genera un PDF temporal i l'envia a imprimir o l'obre al visor per imprimir."""
        if not self.processor or not self.processor.is_loaded():
            messagebox.showwarning("Atenció", "Primer cal carregar una imatge.")
            return

        total = self.poster_config.total_sheets
        confirm = messagebox.askokcancel(
            "Confirmar impressió",
            f"Es generarà el document de {total} fulls A4 preparat per imprimir.\n\nVols continuar?"
        )
        if not confirm:
            return

        def task():
            try:
                self.set_processing_state(True, "Preparant impressió dels fulls...")
                import time
                temp_pdf = os.path.join(tempfile.gettempdir(), f"fotoposter_{os.getpid()}_{int(time.time())}.pdf")

                def progress(cur, tot):
                    pct = int((cur / tot) * 100)
                    self.prog_bar["value"] = pct
                    self.lbl_progress.config(text=f"Processant pàgina {cur} de {tot} ({pct}%)...")

                self.processor.export_pdf(temp_pdf, self.poster_config, progress_callback=progress)
                self.set_processing_state(False)

                # Intentar primer la comanda d'impressió silenciosa directa de Windows
                try:
                    os.startfile(temp_pdf, "print")
                    messagebox.showinfo("Enviat a la impressora", f"S'han enviat els {total} fulls A4 a la cua d'impressió.")
                except OSError:
                    # [WinError 1155] o no hi ha aplicació associada al verb 'print':
                    # Obrim el PDF amb el visor predeterminat del sistema (Edge, Chrome, Acrobat, etc.)
                    try:
                        os.startfile(temp_pdf)
                        messagebox.showinfo(
                            "Llest per imprimir",
                            f"Windows no disposa d'un programa d'impressió silenciosa en segon pla associat a fitxers PDF (WinError 1155).\n\n"
                            f"✅ S'ha obert el document amb els {total} fulls A4 al teu visor habitual (com Microsoft Edge, Chrome o Acrobat).\n\n"
                            f"👉 Només has de prémer Ctrl + P o fer clic a la icona d'imprimir.\n\n"
                            f"💡 Consell per al muntatge: a la finestra d'impressió, assegura't de triar 'Mida real' o 'Escala: 100%' "
                            f"(sense reduir ni ajustar) perquè les mesures dels fulls encaixin a la perfecció."
                        )
                    except Exception as open_err:
                        messagebox.showerror("Error en obrir el PDF", f"No s'ha pogut obrir el fitxer per imprimir:\n{str(open_err)}")
            except Exception as e:
                self.set_processing_state(False)
                messagebox.showerror("Error d'impressió", f"S'ha produït un error:\n{str(e)}")

        threading.Thread(target=task, daemon=True).start()

    def on_export_images(self):
        """Exporta cada full com a fitxer PNG separat en una carpeta."""
        if not self.processor or not self.processor.is_loaded():
            messagebox.showwarning("Atenció", "Primer cal carregar una imatge.")
            return

        folder = filedialog.askdirectory(title="Selecciona la carpeta on desar els fulls individuals")
        if not folder:
            return

        def task():
            try:
                self.set_processing_state(True, "Exportant fulls solts en PNG...")

                def progress(cur, tot):
                    pct = int((cur / tot) * 100)
                    self.prog_bar["value"] = pct
                    self.lbl_progress.config(text=f"Desant imatge {cur} de {tot}...")

                paths = self.processor.export_images(folder, self.poster_config, format="PNG", progress_callback=progress)
                self.set_processing_state(False)

                resp = messagebox.askyesno(
                    "Fulls exportats!",
                    f"S'han desat correctament {len(paths)} fitxers A4 a:\n{folder}\n\nVols obrir la carpeta?"
                )
                if resp:
                    os.startfile(folder)
            except Exception as e:
                self.set_processing_state(False)
                messagebox.showerror("Error en exportar imatges", f"S'ha produït un error:\n{str(e)}")

        threading.Thread(target=task, daemon=True).start()

    def show_mounting_tips(self):
        tips = (
            "📌 CONSELLS PER MUNTAR EL TEU PÒSTER MULTI-FULL:\n\n"
            "1. Impressió:\n"
            "   - Assegura't que l'opció 'Escala' del controlador d'impressió estigui al 100% o 'Mida real' (sense ajustar).\n\n"
            "2. Retall i Marques de Tall:\n"
            "   - Cada full compta amb petites marques de guia a les cantonades.\n"
            "   - Retalla només la vora dreta o esquerra segons el sentit de solapament que prefereixis.\n\n"
            "3. Solapament (Overlap):\n"
            "   - Si has seleccionat 5 o 10 mm de solapament, pots muntar un full lleugerament damunt del següent utilitzant cinta adhesiva de doble cara o cola de barra.\n\n"
            "4. Ordre:\n"
            "   - Cada pàgina inclou al peu el seu número i posició (ex: Full 1/4 - Fila 1, Col 1) per facilitar el muntatge d'esquerra a dreta i de dalt a baix."
        )
        messagebox.showinfo("Guia de Muntatge del Pòster", tips)

    def show_about(self):
        info = (
            "FotoPoster A4 v1.0\n"
            "Aplicació per imprimir imatges en múltiples fulls A4.\n\n"
            "• Suport per a tants fulls com vulguis (files i columnes lliures).\n"
            "• Color o Escala de grisos.\n"
            "• Orientació Retrat (210×297 mm) o Apaïsat (297×210 mm).\n"
            "• Marques de tall i numeració de muntatge.\n"
            "• Exportació directa a PDF d'alta definició (300 DPI).\n"
            "• Previsualització en temps real."
        )
        messagebox.showinfo("Quant a FotoPoster A4", info)


if __name__ == "__main__":
    app = FotoPosterApp()
    app.mainloop()
