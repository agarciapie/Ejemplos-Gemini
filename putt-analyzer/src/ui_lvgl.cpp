#include "ui_lvgl.h"
#include "putt_engine.h"
#include <math.h>
#include <stdio.h>

namespace {

constexpr uint32_t COL_BG      = 0x000000;
constexpr uint32_t COL_CARD    = 0x11151B;
constexpr uint32_t COL_BORDER  = 0x262D38;
constexpr uint32_t COL_WHITE   = 0xFFFFFF;
constexpr uint32_t COL_GRAY    = 0x8E969E;
constexpr uint32_t COL_DIM     = 0x525A64;
constexpr uint32_t COL_GREEN   = 0x22C55E;
constexpr uint32_t COL_AMBER   = 0xF59E0B;
constexpr uint32_t COL_RED     = 0xEF4444;

const char* SCREEN_TITLES[9] = {
    "Preparació",
    "Resum",
    "Angle de cara",
    "Repetició",
    "Ritme",
    "Recorregut",
    "Rodament",
    "Impacte (est.)",
    "Ajustos"
};

const char* pathLabel(PathDirection d) {
    switch (d) {
        case PathDirection::STRAIGHT:  return "Recta";
        case PathDirection::IN_TO_OUT: return "Dins-Fora";
        case PathDirection::OUT_TO_IN: return "Fora-Dins";
    }
    return "Recta";
}

lv_obj_t* makeLabel(lv_obj_t* parent, const char* text, const lv_font_t* font, uint32_t color_hex) {
    lv_obj_t* l = lv_label_create(parent);
    lv_label_set_text(l, text);
    lv_obj_set_style_text_font(l, font, 0);
    lv_obj_set_style_text_color(l, lv_color_hex(color_hex), 0);
    return l;
}

float clampf(float v, float lo, float hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

} // namespace

// =============================================================================
// INICIALITZACIÓ GENERAL
// =============================================================================

void PuttUiLvgl::init(const PutterConfig& cfg, ConfigChangedCallback on_cfg_change) {
    cfg_           = cfg;
    on_cfg_change_ = on_cfg_change;

    lv_obj_t* scr = lv_scr_act();
    lv_obj_set_style_bg_color(scr, lv_color_hex(COL_BG), 0);
    lv_obj_set_style_bg_opa(scr, LV_OPA_COVER, 0);
    lv_obj_clear_flag(scr, LV_OBJ_FLAG_SCROLLABLE);

    // Carrusel horitzontal de 9 pantalles amb swipe suau
    tileview_ = lv_tileview_create(scr);
    lv_obj_set_size(tileview_, 466, 466);
    lv_obj_center(tileview_);
    lv_obj_set_style_bg_color(tileview_, lv_color_hex(COL_BG), 0);
    lv_obj_set_style_bg_opa(tileview_, LV_OPA_COVER, 0);
    lv_obj_set_scrollbar_mode(tileview_, LV_SCROLLBAR_MODE_OFF);
    lv_obj_add_event_cb(tileview_, onTileChanged, LV_EVENT_VALUE_CHANGED, this);

    for (uint8_t i = 0; i < NUM_SCREENS; ++i) {
        tiles_[i] = lv_tileview_add_tile(tileview_, i, 0, LV_DIR_HOR);
        lv_obj_set_style_bg_color(tiles_[i], lv_color_hex(COL_BG), 0);
        lv_obj_set_style_bg_opa(tiles_[i], LV_OPA_COVER, 0);
        lv_obj_clear_flag(tiles_[i], LV_OBJ_FLAG_SCROLLABLE);
    }

    buildSetupTile(tiles_[0]);
    buildStatsTile(tiles_[1]);
    buildFaceTile(tiles_[2]);
    buildReplayTile(tiles_[3]);
    buildTempoTile(tiles_[4]);
    buildLengthTile(tiles_[5]);
    buildRollTile(tiles_[6]);
    buildStrikeTile(tiles_[7]);
    buildSettingsTile(tiles_[8]);

    buildOverlay(scr);
    refreshSettingsLabels();
    goToScreen(1, false); // Arrenca a "Resum"

    // Temporitzador per animar la pantalla "Repetició" quan està activa
    replay_timer_ = lv_timer_create(onReplayTimer, 45, this);
}

void PuttUiLvgl::buildOverlay(lv_obj_t* parent) {
    // Arc superior d'estat (248°..292° = centrat a les 12 en punt)
    arc_status_ = lv_arc_create(parent);
    lv_obj_set_size(arc_status_, 432, 432);
    lv_obj_center(arc_status_);
    lv_arc_set_bg_angles(arc_status_, 248, 292);
    lv_arc_set_angles(arc_status_, 248, 292);
    lv_obj_remove_style(arc_status_, nullptr, LV_PART_KNOB);
    lv_obj_clear_flag(arc_status_, LV_OBJ_FLAG_CLICKABLE);
    lv_obj_set_style_arc_width(arc_status_, 7, LV_PART_MAIN);
    lv_obj_set_style_arc_width(arc_status_, 7, LV_PART_INDICATOR);
    lv_obj_set_style_arc_color(arc_status_, lv_color_hex(0x1E2421), LV_PART_MAIN);
    lv_obj_set_style_arc_color(arc_status_, lv_color_hex(COL_GREEN), LV_PART_INDICATOR);
    lv_obj_set_style_arc_rounded(arc_status_, true, LV_PART_INDICATOR);

    // Comptador superior
    lbl_top_meta_ = makeLabel(parent, "0 putts", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(lbl_top_meta_, LV_ALIGN_TOP_MID, 0, 44);

    // Barra inferior + títol de pantalla + 9 punts d'indicador
    lv_obj_t* pill = lv_obj_create(parent);
    lv_obj_set_size(pill, 52, 4);
    lv_obj_align(pill, LV_ALIGN_BOTTOM_MID, 0, -48);
    lv_obj_set_style_bg_color(pill, lv_color_hex(COL_DIM), 0);
    lv_obj_set_style_border_width(pill, 0, 0);
    lv_obj_set_style_radius(pill, 4, 0);
    lv_obj_clear_flag(pill, LV_OBJ_FLAG_CLICKABLE);

    lbl_bottom_ = makeLabel(parent, SCREEN_TITLES[1], &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(lbl_bottom_, LV_ALIGN_BOTTOM_MID, 0, -26);

    lv_obj_t* dots_row = lv_obj_create(parent);
    lv_obj_set_size(dots_row, 110, 10);
    lv_obj_align(dots_row, LV_ALIGN_BOTTOM_MID, 0, -12);
    lv_obj_set_style_bg_opa(dots_row, LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_width(dots_row, 0, 0);
    lv_obj_set_style_pad_all(dots_row, 0, 0);
    lv_obj_set_flex_flow(dots_row, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(dots_row, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_column(dots_row, 5, 0);
    lv_obj_clear_flag(dots_row, LV_OBJ_FLAG_CLICKABLE);

    for (uint8_t i = 0; i < NUM_SCREENS; ++i) {
        page_dots_[i] = lv_obj_create(dots_row);
        lv_obj_set_size(page_dots_[i], 5, 5);
        lv_obj_set_style_radius(page_dots_[i], LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_border_width(page_dots_[i], 0, 0);
        lv_obj_set_style_bg_color(page_dots_[i], lv_color_hex(0x2F353D), 0);
    }
}

// =============================================================================
// PANTALLA 0: PREPARACIÓ (Nivellament i posició)
// =============================================================================

void PuttUiLvgl::buildSetupTile(lv_obj_t* parent) {
    lv_obj_t* ring = lv_obj_create(parent);
    lv_obj_set_size(ring, 156, 156);
    lv_obj_align(ring, LV_ALIGN_CENTER, 0, -56);
    lv_obj_set_style_radius(ring, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_color(ring, lv_color_hex(0x0B0F14), 0);
    lv_obj_set_style_border_color(ring, lv_color_hex(COL_BORDER), 0);
    lv_obj_set_style_border_width(ring, 2, 0);
    lv_obj_clear_flag(ring, LV_OBJ_FLAG_SCROLLABLE);

    // Anell central objectiu
    lv_obj_t* inner = lv_obj_create(ring);
    lv_obj_set_size(inner, 44, 44);
    lv_obj_center(inner);
    lv_obj_set_style_radius(inner, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_opa(inner, LV_OPA_TRANSP, 0);
    lv_obj_set_style_border_color(inner, lv_color_hex(COL_GREEN), 0);
    lv_obj_set_style_border_opa(inner, LV_OPA_50, 0);
    lv_obj_set_style_border_width(inner, 1, 0);

    // Bombolla mòbil
    lvl_bubble_ = lv_obj_create(ring);
    lv_obj_set_size(lvl_bubble_, 22, 22);
    lv_obj_center(lvl_bubble_);
    lv_obj_set_style_radius(lvl_bubble_, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_border_width(lvl_bubble_, 0, 0);
    lv_obj_set_style_bg_color(lvl_bubble_, lv_color_hex(COL_GREEN), 0);

    // Lectures Pendent / Caiguda / Angle lie
    auto makeCol = [&](int x_off, const char* title, lv_obj_t** val_out) {
        lv_obj_t* t = makeLabel(parent, title, &lv_font_montserrat_12, COL_GRAY);
        lv_obj_align(t, LV_ALIGN_CENTER, x_off, 48);
        *val_out = makeLabel(parent, "0.0%", &lv_font_montserrat_24, COL_WHITE);
        lv_obj_align(*val_out, LV_ALIGN_CENTER, x_off, 74);
    };
    makeCol(-105, "Pendent", &lbl_pitch_);
    makeCol(   0, "Caiguda", &lbl_roll_);
    makeCol( 105, "Angle lie", &lbl_lie_);
    lv_label_set_text(lbl_lie_, "70.0°");

    lbl_ready_ = makeLabel(parent, "○ MANTÉN QUIET", &lv_font_montserrat_14, COL_AMBER);
    lv_obj_align(lbl_ready_, LV_ALIGN_CENTER, 0, 122);
}

// =============================================================================
// PANTALLA 1: RESUM (4 mètriques personalitzables)
// =============================================================================

void PuttUiLvgl::buildStatsTile(lv_obj_t* parent) {
    const int xs[4] = { -92, 92, -92, 92 };
    const int ys[4] = { -58, -58, 56, 56 };

    for (uint8_t i = 0; i < 4; ++i) {
        lv_obj_t* cell = lv_obj_create(parent);
        lv_obj_set_size(cell, 168, 100);
        lv_obj_align(cell, LV_ALIGN_CENTER, xs[i], ys[i]);
        lv_obj_set_style_bg_opa(cell, LV_OPA_TRANSP, 0);
        lv_obj_set_style_border_width(cell, 0, 0);
        lv_obj_set_style_pad_all(cell, 4, 0);
        lv_obj_clear_flag(cell, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(cell, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_user_data(cell, reinterpret_cast<void*>(static_cast<uintptr_t>(i)));
        lv_obj_add_event_cb(cell, onStatSlotClicked, LV_EVENT_CLICKED, this);

        lbl_s_title_[i] = makeLabel(cell, "--", &lv_font_montserrat_14, COL_GRAY);
        lv_obj_align(lbl_s_title_[i], LV_ALIGN_TOP_MID, 0, 0);

        lbl_s_val_[i] = makeLabel(cell, "--", &lv_font_montserrat_32, COL_WHITE);
        lv_obj_align(lbl_s_val_[i], LV_ALIGN_CENTER, 0, 2);

        lbl_s_sub_[i] = makeLabel(cell, "mitj. --", &lv_font_montserrat_12, COL_DIM);
        lv_obj_align(lbl_s_sub_[i], LV_ALIGN_BOTTOM_MID, 0, 0);
    }
}

// =============================================================================
// PANTALLA 2: ANGLE DE CARA
// =============================================================================

void PuttUiLvgl::buildFaceTile(lv_obj_t* parent) {
    lbl_face_big_ = makeLabel(parent, "0.0°", &lv_font_montserrat_48, COL_WHITE);
    lv_obj_align(lbl_face_big_, LV_ALIGN_CENTER, -76, -54);

    lbl_face_state_ = makeLabel(parent, "Quadrada", &lv_font_montserrat_24, COL_GREEN);
    lv_obj_align(lbl_face_state_, LV_ALIGN_CENTER, -76, -2);

    lv_obj_t* t_lbl = makeLabel(parent, "Ritme", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(t_lbl, LV_ALIGN_CENTER, -76, 48);

    lbl_face_tempo_ = makeLabel(parent, "2.0:1", &lv_font_montserrat_32, COL_WHITE);
    lv_obj_align(lbl_face_tempo_, LV_ALIGN_CENTER, -76, 82);

    // Dibuix minimalista del cap del putter a la dreta
    lv_obj_t* head = lv_obj_create(parent);
    lv_obj_set_size(head, 32, 130);
    lv_obj_align(head, LV_ALIGN_CENTER, 88, 0);
    lv_obj_set_style_bg_color(head, lv_color_hex(0xD1D5DB), 0);
    lv_obj_set_style_border_width(head, 0, 0);
    lv_obj_set_style_radius(head, 6, 0);

    // Línia d'orientació de la cara
    line_face_aim_ = lv_line_create(parent);
    face_aim_pts_[0] = { 60, 233 };
    face_aim_pts_[1] = { 345, 233 };
    lv_line_set_points(line_face_aim_, face_aim_pts_, 2);
    lv_obj_set_style_line_color(line_face_aim_, lv_color_hex(COL_GREEN), 0);
    lv_obj_set_style_line_width(line_face_aim_, 3, 0);
}

// =============================================================================
// PANTALLA 3: REPETICIÓ 2D
// =============================================================================

void PuttUiLvgl::buildReplayTile(lv_obj_t* parent) {
    lv_obj_t* l1 = makeLabel(parent, "Angle cara", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(l1, LV_ALIGN_CENTER, -84, -124);
    lbl_rep_face_ = makeLabel(parent, "+0.0°", &lv_font_montserrat_24, COL_WHITE);
    lv_obj_align(lbl_rep_face_, LV_ALIGN_CENTER, -84, -96);

    lv_obj_t* l2 = makeLabel(parent, "Trajectòria", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(l2, LV_ALIGN_CENTER, 84, -124);
    lbl_rep_path_ = makeLabel(parent, "Recta", &lv_font_montserrat_24, COL_GREEN);
    lv_obj_align(lbl_rep_path_, LV_ALIGN_CENTER, 84, -96);

    // Àrea del traçat 2D
    lv_obj_t* box = lv_obj_create(parent);
    lv_obj_set_size(box, 340, 130);
    lv_obj_align(box, LV_ALIGN_CENTER, 0, -4);
    lv_obj_set_style_bg_color(box, lv_color_hex(0x0A0D11), 0);
    lv_obj_set_style_border_color(box, lv_color_hex(0x1E242D), 0);
    lv_obj_set_style_border_width(box, 1, 0);
    lv_obj_set_style_radius(box, 10, 0);
    lv_obj_set_style_pad_all(box, 0, 0);
    lv_obj_clear_flag(box, LV_OBJ_FLAG_SCROLLABLE);

    line_rep_trace_ = lv_line_create(box);
    lv_obj_set_style_line_color(line_rep_trace_, lv_color_hex(COL_GREEN), 0);
    lv_obj_set_style_line_width(line_rep_trace_, 3, 0);

    obj_rep_head_ = lv_obj_create(box);
    lv_obj_set_size(obj_rep_head_, 10, 38);
    lv_obj_set_pos(obj_rep_head_, 150, 46);
    lv_obj_set_style_bg_color(obj_rep_head_, lv_color_hex(COL_WHITE), 0);
    lv_obj_set_style_border_width(obj_rep_head_, 0, 0);
    lv_obj_set_style_radius(obj_rep_head_, 2, 0);

    // Botons circulars Play/Pausa i Velocitat
    auto makeRoundBtn = [&](int x_off, const char* txt, lv_event_cb_t cb, lv_obj_t** lbl_out) {
        lv_obj_t* btn = lv_btn_create(parent);
        lv_obj_set_size(btn, 54, 54);
        lv_obj_align(btn, LV_ALIGN_CENTER, x_off, 104);
        lv_obj_set_style_radius(btn, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_color(btn, lv_color_hex(0x1B2026), 0);
        lv_obj_set_style_border_color(btn, lv_color_hex(COL_BORDER), 0);
        lv_obj_set_style_border_width(btn, 1, 0);
        lv_obj_add_event_cb(btn, cb, LV_EVENT_CLICKED, this);
        *lbl_out = makeLabel(btn, txt, &lv_font_montserrat_16, COL_WHITE);
        lv_obj_center(*lbl_out);
    };
    makeRoundBtn(-100, "||",   onReplayPlayClicked,  &lbl_rep_play_);
    makeRoundBtn( 100, "0.5x", onReplaySpeedClicked, &lbl_rep_spd_);
}

// =============================================================================
// PANTALLA 4: RITME (Tempo)
// =============================================================================

void PuttUiLvgl::buildTempoTile(lv_obj_t* parent) {
    lv_obj_t* t = makeLabel(parent, "Ritme", &lv_font_montserrat_16, COL_GRAY);
    lv_obj_align(t, LV_ALIGN_CENTER, 0, -118);

    lbl_tmp_ratio_ = makeLabel(parent, "2.0:1", &lv_font_montserrat_48, COL_WHITE);
    lv_obj_align(lbl_tmp_ratio_, LV_ALIGN_CENTER, 0, -66);

    lbl_tmp_ms_ = makeLabel(parent, "547 ms enrere · 273 ms endavant", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(lbl_tmp_ms_, LV_ALIGN_CENTER, 0, -16);

    lbl_tmp_badge_ = makeLabel(parent, "Bon ritme", &lv_font_montserrat_24, COL_GREEN);
    lv_obj_align(lbl_tmp_badge_, LV_ALIGN_CENTER, 0, 22);

    // Barra visual 1.0 — 2.0 — 3.0
    lv_obj_t* track = lv_obj_create(parent);
    lv_obj_set_size(track, 300, 10);
    lv_obj_align(track, LV_ALIGN_CENTER, 0, 74);
    lv_obj_set_style_bg_color(track, lv_color_hex(0x232830), 0);
    lv_obj_set_style_border_width(track, 0, 0);
    lv_obj_set_style_radius(track, 5, 0);
    lv_obj_set_style_pad_all(track, 0, 0);
    lv_obj_clear_flag(track, LV_OBJ_FLAG_SCROLLABLE);

    lv_obj_t* zone = lv_obj_create(track);
    lv_obj_set_size(zone, 54, 10);
    lv_obj_align(zone, LV_ALIGN_CENTER, 0, 0);
    lv_obj_set_style_bg_color(zone, lv_color_hex(COL_GREEN), 0);
    lv_obj_set_style_border_width(zone, 0, 0);
    lv_obj_set_style_radius(zone, 5, 0);

    obj_tmp_dot_ = lv_obj_create(parent);
    lv_obj_set_size(obj_tmp_dot_, 18, 18);
    lv_obj_align(obj_tmp_dot_, LV_ALIGN_CENTER, 0, 74);
    lv_obj_set_style_radius(obj_tmp_dot_, LV_RADIUS_CIRCLE, 0);
    lv_obj_set_style_bg_color(obj_tmp_dot_, lv_color_hex(COL_WHITE), 0);
    lv_obj_set_style_border_width(obj_tmp_dot_, 0, 0);

    lv_obj_t* s1 = makeLabel(parent, "1.0", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(s1, LV_ALIGN_CENTER, -135, 102);
    lv_obj_t* s2 = makeLabel(parent, "2.0", &lv_font_montserrat_14, COL_GREEN);
    lv_obj_align(s2, LV_ALIGN_CENTER, 0, 102);
    lv_obj_t* s3 = makeLabel(parent, "3.0", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(s3, LV_ALIGN_CENTER, 135, 102);
}

// =============================================================================
// PANTALLA 5: RECORREGUT (Length)
// =============================================================================

void PuttUiLvgl::buildLengthTile(lv_obj_t* parent) {
    lv_obj_t* lf = makeLabel(parent, "Endavant", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(lf, LV_ALIGN_CENTER, -88, -108);
    lbl_len_follow_ = makeLabel(parent, "26.9 cm", &lv_font_montserrat_32, COL_WHITE);
    lv_obj_align(lbl_len_follow_, LV_ALIGN_CENTER, -88, -72);
    lbl_len_f_sub_ = makeLabel(parent, "mitj. --", &lv_font_montserrat_12, COL_DIM);
    lv_obj_align(lbl_len_f_sub_, LV_ALIGN_CENTER, -88, -42);

    lv_obj_t* lb = makeLabel(parent, "Enrere", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(lb, LV_ALIGN_CENTER, 88, -108);
    lbl_len_back_ = makeLabel(parent, "24.4 cm", &lv_font_montserrat_32, COL_WHITE);
    lv_obj_align(lbl_len_back_, LV_ALIGN_CENTER, 88, -72);
    lbl_len_b_sub_ = makeLabel(parent, "mitj. --", &lv_font_montserrat_12, COL_DIM);
    lv_obj_align(lbl_len_b_sub_, LV_ALIGN_CENTER, 88, -42);

    // Barra comparativa horitzontal
    lv_obj_t* bar_bg = lv_obj_create(parent);
    lv_obj_set_size(bar_bg, 320, 22);
    lv_obj_align(bar_bg, LV_ALIGN_CENTER, 0, 12);
    lv_obj_set_style_bg_color(bar_bg, lv_color_hex(0x1A1F26), 0);
    lv_obj_set_style_border_width(bar_bg, 0, 0);
    lv_obj_set_style_radius(bar_bg, 4, 0);
    lv_obj_set_style_pad_all(bar_bg, 0, 0);
    lv_obj_clear_flag(bar_bg, LV_OBJ_FLAG_SCROLLABLE);

    bar_len_follow_ = lv_obj_create(bar_bg);
    lv_obj_set_size(bar_len_follow_, 165, 22);
    lv_obj_align(bar_len_follow_, LV_ALIGN_LEFT_MID, 0, 0);
    lv_obj_set_style_bg_color(bar_len_follow_, lv_color_hex(0xF3F4F6), 0);
    lv_obj_set_style_border_width(bar_len_follow_, 0, 0);
    lv_obj_set_style_radius(bar_len_follow_, 0, 0);

    bar_len_back_ = lv_obj_create(bar_bg);
    lv_obj_set_size(bar_len_back_, 155, 22);
    lv_obj_align(bar_len_back_, LV_ALIGN_RIGHT_MID, 0, 0);
    lv_obj_set_style_bg_color(bar_len_back_, lv_color_hex(COL_GREEN), 0);
    lv_obj_set_style_border_width(bar_len_back_, 0, 0);
    lv_obj_set_style_radius(bar_len_back_, 0, 0);

    lbl_len_ratio_ = makeLabel(parent, "Ràtio 1.10", &lv_font_montserrat_24, COL_GREEN);
    lv_obj_align(lbl_len_ratio_, LV_ALIGN_CENTER, 0, 62);

    lbl_len_cons_ = makeLabel(parent, "Consistència -- · Últims 10", &lv_font_montserrat_16, COL_WHITE);
    lv_obj_align(lbl_len_cons_, LV_ALIGN_CENTER, 0, 98);
}

// =============================================================================
// PANTALLA 6: RODAMENT (Roll)
// =============================================================================

void PuttUiLvgl::buildRollTile(lv_obj_t* parent) {
    lv_obj_t* t1 = makeLabel(parent, "Vel. bola est.", &lv_font_montserrat_16, COL_GRAY);
    lv_obj_align(t1, LV_ALIGN_CENTER, 0, -110);

    lbl_roll_spd_ = makeLabel(parent, "5.8 km/h", &lv_font_montserrat_48, COL_WHITE);
    lv_obj_align(lbl_roll_spd_, LV_ALIGN_CENTER, 0, -58);

    lv_obj_t* t2 = makeLabel(parent, "Rodament est.", &lv_font_montserrat_16, COL_GRAY);
    lv_obj_align(t2, LV_ALIGN_CENTER, 0, 12);

    lbl_roll_dist_ = makeLabel(parent, "2.3 m", &lv_font_montserrat_48, COL_WHITE);
    lv_obj_align(lbl_roll_dist_, LV_ALIGN_CENTER, 0, 62);

    lv_obj_t* btn = lv_btn_create(parent);
    lv_obj_set_size(btn, 180, 36);
    lv_obj_align(btn, LV_ALIGN_CENTER, 0, 124);
    lv_obj_set_style_radius(btn, 18, 0);
    lv_obj_set_style_bg_color(btn, lv_color_hex(COL_CARD), 0);
    lv_obj_set_style_border_color(btn, lv_color_hex(COL_BORDER), 0);
    lv_obj_set_style_border_width(btn, 1, 0);
    lv_obj_add_event_cb(btn, onStimpClicked, LV_EVENT_CLICKED, this);

    lbl_roll_stimp_ = makeLabel(btn, "Vel. green 10", &lv_font_montserrat_16, COL_WHITE);
    lv_obj_center(lbl_roll_stimp_);
}

// =============================================================================
// PANTALLA 7: IMPACTE (Strike est.)
// =============================================================================

void PuttUiLvgl::buildStrikeTile(lv_obj_t* parent) {
    // Esquema de la cara del putter
    lv_obj_t* face = lv_obj_create(parent);
    lv_obj_set_size(face, 280, 74);
    lv_obj_align(face, LV_ALIGN_CENTER, 0, -52);
    lv_obj_set_style_bg_color(face, lv_color_hex(0xD1D5DB), 0);
    lv_obj_set_style_border_width(face, 0, 0);
    lv_obj_set_style_radius(face, 14, 0);
    lv_obj_set_style_pad_all(face, 0, 0);
    lv_obj_clear_flag(face, LV_OBJ_FLAG_SCROLLABLE);

    // Creu central de referència
    lv_obj_t* hline = lv_obj_create(face);
    lv_obj_set_size(hline, 260, 1);
    lv_obj_center(hline);
    lv_obj_set_style_bg_color(hline, lv_color_hex(0x4B5563), 0);
    lv_obj_set_style_border_width(hline, 0, 0);

    lv_obj_t* vline = lv_obj_create(face);
    lv_obj_set_size(vline, 1, 64);
    lv_obj_center(vline);
    lv_obj_set_style_bg_color(vline, lv_color_hex(0x4B5563), 0);
    lv_obj_set_style_border_width(vline, 0, 0);

    for (uint8_t i = 0; i < STRIKE_MAX_DOTS; ++i) {
        strike_dots_[i] = lv_obj_create(face);
        lv_obj_set_size(strike_dots_[i], 12, 12);
        lv_obj_set_style_radius(strike_dots_[i], LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_color(strike_dots_[i], lv_color_hex(COL_GREEN), 0);
        lv_obj_set_style_border_width(strike_dots_[i], 0, 0);
        lv_obj_add_flag(strike_dots_[i], LV_OBJ_FLAG_HIDDEN);
    }

    lv_obj_t* lt = makeLabel(parent, "Punta-taló", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(lt, LV_ALIGN_CENTER, -84, 34);
    lbl_str_toe_ = makeLabel(parent, "0 mm ctr", &lv_font_montserrat_24, COL_WHITE);
    lv_obj_align(lbl_str_toe_, LV_ALIGN_CENTER, -84, 66);

    lv_obj_t* lh = makeLabel(parent, "Alçada", &lv_font_montserrat_14, COL_GRAY);
    lv_obj_align(lh, LV_ALIGN_CENTER, 84, 34);
    lbl_str_hgt_ = makeLabel(parent, "0 mm ctr", &lv_font_montserrat_24, COL_WHITE);
    lv_obj_align(lbl_str_hgt_, LV_ALIGN_CENTER, 84, 66);
}

// =============================================================================
// PANTALLA 8: AJUSTOS
// =============================================================================

void PuttUiLvgl::buildSettingsTile(lv_obj_t* parent) {
    const char* titles[5] = {
        "Sistema d'unitats",
        "Longitud putter",
        "Jugador",
        "Vel. green (Stimp)",
        "Bateria"
    };
    lv_obj_t** vals[5] = {
        &lbl_set_units_, &lbl_set_len_, &lbl_set_hand_, &lbl_set_stimp_, &lbl_set_batt_
    };

    for (uint8_t i = 0; i < 5; ++i) {
        lv_obj_t* row = lv_obj_create(parent);
        lv_obj_set_size(row, 300, 42);
        lv_obj_align(row, LV_ALIGN_CENTER, 0, -96 + i * 48);
        lv_obj_set_style_bg_color(row, lv_color_hex(COL_CARD), 0);
        lv_obj_set_style_border_color(row, lv_color_hex(COL_BORDER), 0);
        lv_obj_set_style_border_width(row, 1, 0);
        lv_obj_set_style_radius(row, 12, 0);
        lv_obj_set_style_pad_hor(row, 14, 0);
        lv_obj_clear_flag(row, LV_OBJ_FLAG_SCROLLABLE);

        if (i < 4) {
            lv_obj_add_flag(row, LV_OBJ_FLAG_CLICKABLE);
            lv_obj_set_user_data(row, reinterpret_cast<void*>(static_cast<uintptr_t>(i)));
            lv_obj_add_event_cb(row, onSettingClicked, LV_EVENT_CLICKED, this);
        }

        lv_obj_t* l = makeLabel(row, titles[i], &lv_font_montserrat_14, COL_WHITE);
        lv_obj_align(l, LV_ALIGN_LEFT_MID, 0, 0);

        *vals[i] = makeLabel(row, "--", &lv_font_montserrat_14, COL_GREEN);
        lv_obj_align(*vals[i], LV_ALIGN_RIGHT_MID, 0, 0);
    }
}

// =============================================================================
// ACTUALITZACIÓ DE DADES DES DEL MOTOR DSP
// =============================================================================

void PuttUiLvgl::updateSetup(const SetupStatus& setup) {
    const float max_px = 54.0f;
    const int bx = static_cast<int>(clampf((setup.roll_pct / 5.0f) * max_px, -max_px, max_px));
    const int by = static_cast<int>(clampf((-setup.pitch_pct / 5.0f) * max_px, -max_px, max_px));
    lv_obj_align(lvl_bubble_, LV_ALIGN_CENTER, bx, by);

    const bool flat = hypotf(setup.pitch_pct, setup.roll_pct) < 1.2f;
    lv_obj_set_style_bg_color(lvl_bubble_, lv_color_hex(flat ? COL_GREEN : COL_AMBER), 0);

    char buf[32];
    snprintf(buf, sizeof(buf), "%+.1f%%", setup.pitch_pct);
    lv_label_set_text(lbl_pitch_, buf);
    snprintf(buf, sizeof(buf), "%+.1f%%", setup.roll_pct);
    lv_label_set_text(lbl_roll_, buf);
    snprintf(buf, sizeof(buf), "%.1f°", setup.lie_deg);
    lv_label_set_text(lbl_lie_, buf);

    if (setup.is_steady) {
        lv_label_set_text(lbl_ready_, "● LLEST · Cara 0.0°");
        lv_obj_set_style_text_color(lbl_ready_, lv_color_hex(COL_GREEN), 0);
    } else {
        lv_label_set_text(lbl_ready_, "○ MANTÉN QUIET");
        lv_obj_set_style_text_color(lbl_ready_, lv_color_hex(COL_AMBER), 0);
    }

    if (active_screen_ == 0) {
        lv_obj_set_style_arc_color(arc_status_, lv_color_hex(setup.is_steady ? COL_GREEN : COL_AMBER), LV_PART_INDICATOR);
    }
}

void PuttUiLvgl::updatePutt(const PuttMetrics& last, const SessionStats& stats,
                            const PuttMetrics* history, uint16_t history_count) {
    last_putt_  = last;
    last_stats_ = stats;
    has_putt_   = last.valid;

    // Punts d'impacte (Últims 10)
    const uint16_t show_n = (history_count < STRIKE_MAX_DOTS) ? history_count : STRIKE_MAX_DOTS;
    const uint16_t start  = history_count - show_n;
    for (uint8_t i = 0; i < STRIKE_MAX_DOTS; ++i) {
        if (i < show_n && history != nullptr) {
            const PuttMetrics& m = history[start + i];
            const int x = static_cast<int>(clampf(140.0f - m.strike_toe_mm * 4.5f, 12.0f, 268.0f)) - 6;
            const int y = static_cast<int>(clampf(37.0f - m.strike_height_mm * 4.0f, 8.0f, 64.0f)) - 6;
            lv_obj_set_pos(strike_dots_[i], x, y);
            const bool is_last = (i == show_n - 1);
            lv_obj_set_style_border_width(strike_dots_[i], is_last ? 2 : 0, 0);
            lv_obj_set_style_border_color(strike_dots_[i], lv_color_hex(COL_WHITE), 0);
            lv_obj_clear_flag(strike_dots_[i], LV_OBJ_FLAG_HIDDEN);
        } else {
            lv_obj_add_flag(strike_dots_[i], LV_OBJ_FLAG_HIDDEN);
        }
    }

    // Punts del Replay 2D
    replay_pts_count_ = last.replay_count;
    for (uint8_t i = 0; i < replay_pts_count_; ++i) {
        // Mapeig: x_cm (-40..+40) -> 30..310 (enrere a la dreta, endavant a l'esquerra)
        const float px = clampf(155.0f - last.replay[i].x_cm * 3.8f, 12.0f, 328.0f);
        const float py = clampf(65.0f  + last.replay[i].y_cm * 4.5f, 12.0f, 118.0f);
        replay_pts_[i] = { static_cast<lv_coord_t>(px), static_cast<lv_coord_t>(py) };
    }
    replay_step_ = 0;
    if (replay_pts_count_ >= 2) {
        lv_line_set_points(line_rep_trace_, replay_pts_, replay_pts_count_);
    }

    refreshAllDataScreens();
    updatePageChrome();
}

void PuttUiLvgl::updateBattery(uint8_t percent) {
    battery_pct_ = percent;
    char buf[16];
    snprintf(buf, sizeof(buf), "%u%%", battery_pct_);
    lv_label_set_text(lbl_set_batt_, buf);
}

void PuttUiLvgl::refreshAllDataScreens() {
    if (!has_putt_) return;

    const bool metric = (cfg_.units == UnitSystem::METRIC);
    char buf[64];

    // 1. Resum (4 stats)
    refreshStatsCells();

    // 2. Angle de cara
    snprintf(buf, sizeof(buf), "%.1f°", fabsf(last_putt_.face_angle_deg));
    lv_label_set_text(lbl_face_big_, buf);
    if (last_putt_.face_angle_deg > 0.25f) {
        lv_label_set_text(lbl_face_state_, "Oberta");
        lv_obj_set_style_text_color(lbl_face_state_, lv_color_hex(last_putt_.face_angle_deg > 1.0f ? COL_AMBER : COL_GRAY), 0);
    } else if (last_putt_.face_angle_deg < -0.25f) {
        lv_label_set_text(lbl_face_state_, "Tancada");
        lv_obj_set_style_text_color(lbl_face_state_, lv_color_hex(last_putt_.face_angle_deg < -1.0f ? COL_AMBER : COL_GRAY), 0);
    } else {
        lv_label_set_text(lbl_face_state_, "Quadrada");
        lv_obj_set_style_text_color(lbl_face_state_, lv_color_hex(COL_GREEN), 0);
    }
    snprintf(buf, sizeof(buf), "%.1f:1", last_putt_.tempo_ratio);
    lv_label_set_text(lbl_face_tempo_, buf);

    const float dy = clampf(last_putt_.face_angle_deg * 10.0f, -45.0f, 45.0f);
    face_aim_pts_[0] = { 60, static_cast<lv_coord_t>(233 - dy) };
    face_aim_pts_[1] = { 345, static_cast<lv_coord_t>(233 + dy * 0.2f) };
    lv_line_set_points(line_face_aim_, face_aim_pts_, 2);

    // 3. Repetició capçalera
    snprintf(buf, sizeof(buf), "%+.1f°", last_putt_.face_angle_deg);
    lv_label_set_text(lbl_rep_face_, buf);
    lv_label_set_text(lbl_rep_path_, pathLabel(last_putt_.path_dir));
    lv_obj_set_style_text_color(lbl_rep_path_,
        lv_color_hex(last_putt_.path_dir == PathDirection::STRAIGHT ? COL_GREEN : COL_AMBER), 0);

    // 4. Ritme
    snprintf(buf, sizeof(buf), "%.1f:1", last_putt_.tempo_ratio);
    lv_label_set_text(lbl_tmp_ratio_, buf);
    snprintf(buf, sizeof(buf), "%u ms enrere · %u ms endavant", last_putt_.back_time_ms, last_putt_.forward_time_ms);
    lv_label_set_text(lbl_tmp_ms_, buf);
    if (last_putt_.tempo_ratio < 1.8f) {
        lv_label_set_text(lbl_tmp_badge_, "Massa ràpid");
        lv_obj_set_style_text_color(lbl_tmp_badge_, lv_color_hex(COL_AMBER), 0);
    } else if (last_putt_.tempo_ratio > 2.25f) {
        lv_label_set_text(lbl_tmp_badge_, "Massa lent");
        lv_obj_set_style_text_color(lbl_tmp_badge_, lv_color_hex(COL_AMBER), 0);
    } else {
        lv_label_set_text(lbl_tmp_badge_, "Bon ritme");
        lv_obj_set_style_text_color(lbl_tmp_badge_, lv_color_hex(COL_GREEN), 0);
    }
    const float t_norm = clampf((last_putt_.tempo_ratio - 1.0f) / 2.0f, 0.0f, 1.0f);
    lv_obj_align(obj_tmp_dot_, LV_ALIGN_CENTER, static_cast<lv_coord_t>((t_norm - 0.5f) * 280.0f), 74);

    // 5. Recorregut
    const float f_val = metric ? last_putt_.follow_length_cm : (last_putt_.follow_length_cm / 2.54f);
    const float b_val = metric ? last_putt_.back_length_cm   : (last_putt_.back_length_cm / 2.54f);
    const char* l_unit = metric ? "cm" : "in";
    snprintf(buf, sizeof(buf), "%.1f %s", f_val, l_unit);
    lv_label_set_text(lbl_len_follow_, buf);
    snprintf(buf, sizeof(buf), "%.1f %s", b_val, l_unit);
    lv_label_set_text(lbl_len_back_, buf);

    const float f_avg = metric ? last_stats_.avg_follow_cm : (last_stats_.avg_follow_cm / 2.54f);
    const float b_avg = metric ? last_stats_.avg_back_cm   : (last_stats_.avg_back_cm / 2.54f);
    snprintf(buf, sizeof(buf), "mitj. %.1f", f_avg);
    lv_label_set_text(lbl_len_f_sub_, buf);
    snprintf(buf, sizeof(buf), "mitj. %.1f", b_avg);
    lv_label_set_text(lbl_len_b_sub_, buf);

    const float tot = last_putt_.follow_length_cm + last_putt_.back_length_cm;
    const int fw = (tot > 0.1f) ? static_cast<int>(clampf((last_putt_.follow_length_cm / tot) * 320.0f, 80.0f, 240.0f)) : 160;
    lv_obj_set_width(bar_len_follow_, fw);
    lv_obj_set_width(bar_len_back_, 320 - fw);

    snprintf(buf, sizeof(buf), "Ràtio %.2f", last_putt_.length_ratio);
    lv_label_set_text(lbl_len_ratio_, buf);
    snprintf(buf, sizeof(buf), "Consistència %u · Últims 10", last_stats_.consistency_score);
    lv_label_set_text(lbl_len_cons_, buf);

    // 6. Rodament
    const float b_spd = metric ? last_putt_.est_ball_speed_kmh : (last_putt_.est_ball_speed_kmh * 0.621371f);
    const float r_m   = PuttEngine::estimateRollMeters(last_putt_.est_ball_speed_kmh, cfg_.green_stimp);
    const float r_val = metric ? r_m : (r_m * 3.28084f);
    snprintf(buf, sizeof(buf), "%.1f %s", b_spd, metric ? "km/h" : "mph");
    lv_label_set_text(lbl_roll_spd_, buf);
    snprintf(buf, sizeof(buf), "%.1f %s", r_val, metric ? "m" : "ft");
    lv_label_set_text(lbl_roll_dist_, buf);
    snprintf(buf, sizeof(buf), "Vel. green %.0f", cfg_.green_stimp);
    lv_label_set_text(lbl_roll_stimp_, buf);

    // 7. Impacte
    const int toe_mm = static_cast<int>(roundf(last_putt_.strike_toe_mm));
    if (toe_mm == 0) snprintf(buf, sizeof(buf), "0 mm ctr");
    else snprintf(buf, sizeof(buf), "%d mm %s", abs(toe_mm), toe_mm > 0 ? "punta" : "taló");
    lv_label_set_text(lbl_str_toe_, buf);

    const int hgt_mm = static_cast<int>(roundf(last_putt_.strike_height_mm));
    if (hgt_mm == 0) snprintf(buf, sizeof(buf), "0 mm ctr");
    else snprintf(buf, sizeof(buf), "%d mm %s", abs(hgt_mm), hgt_mm > 0 ? "alt" : "baix");
    lv_label_set_text(lbl_str_hgt_, buf);
}

void PuttUiLvgl::refreshStatsCells() {
    const bool metric = (cfg_.units == UnitSystem::METRIC);
    char vbuf[32], sbuf[32];

    for (uint8_t i = 0; i < 4; ++i) {
        const uint8_t key = stat_slots_[i];
        uint32_t col = COL_WHITE;

        switch (key) {
            case 0: // Angle cara
                lv_label_set_text(lbl_s_title_[i], "Angle cara");
                snprintf(vbuf, sizeof(vbuf), "%+.1f°", last_putt_.face_angle_deg);
                snprintf(sbuf, sizeof(sbuf), "mitj. %+.1f · ±%.1f", last_stats_.avg_face_deg, last_stats_.std_face_deg);
                col = fabsf(last_putt_.face_angle_deg) <= 0.5f ? COL_WHITE : COL_AMBER;
                break;
            case 1: // Trajectòria
                lv_label_set_text(lbl_s_title_[i], "Trajectòria");
                snprintf(vbuf, sizeof(vbuf), "%s", pathLabel(last_putt_.path_dir));
                snprintf(sbuf, sizeof(sbuf), "%s", cfg_.handedness == Handedness::RIGHT_HANDED ? "Dretà" : "Esquerrà");
                col = (last_putt_.path_dir == PathDirection::STRAIGHT) ? COL_GREEN : COL_AMBER;
                break;
            case 2: // Ritme
                lv_label_set_text(lbl_s_title_[i], "Ritme");
                snprintf(vbuf, sizeof(vbuf), "%.1f:1", last_putt_.tempo_ratio);
                snprintf(sbuf, sizeof(sbuf), "mitj. %.1f · ±%.1f", last_stats_.avg_tempo, last_stats_.std_tempo);
                break;
            case 3: { // Impacte est.
                lv_label_set_text(lbl_s_title_[i], "Impacte est.");
                const int tmm = static_cast<int>(roundf(last_putt_.strike_toe_mm));
                if (tmm == 0) snprintf(vbuf, sizeof(vbuf), "0 mm");
                else snprintf(vbuf, sizeof(vbuf), "%d %s", abs(tmm), tmm > 0 ? "punta" : "taló");
                snprintf(sbuf, sizeof(sbuf), "mitj. %.0f · ±%.0f", fabsf(last_stats_.avg_strike_mm), last_stats_.std_strike_mm);
                break;
            }
            case 4: // Temps enrere
                lv_label_set_text(lbl_s_title_[i], "Temps enrere");
                snprintf(vbuf, sizeof(vbuf), "%u ms", last_putt_.back_time_ms);
                snprintf(sbuf, sizeof(sbuf), "Ritme %.1f:1", last_putt_.tempo_ratio);
                break;
            case 5: // Temps endavant
                lv_label_set_text(lbl_s_title_[i], "Temps endavant");
                snprintf(vbuf, sizeof(vbuf), "%u ms", last_putt_.forward_time_ms);
                snprintf(sbuf, sizeof(sbuf), "Pausa %u ms", last_putt_.pause_top_ms);
                break;
            case 6: // Pausa dalt
                lv_label_set_text(lbl_s_title_[i], "Pausa dalt");
                snprintf(vbuf, sizeof(vbuf), "%u ms", last_putt_.pause_top_ms);
                snprintf(sbuf, sizeof(sbuf), "Transició");
                break;
            default: { // Vel. pal
                lv_label_set_text(lbl_s_title_[i], "Vel. pal");
                const float cs = metric ? last_putt_.club_speed_kmh : (last_putt_.club_speed_kmh * 0.621371f);
                snprintf(vbuf, sizeof(vbuf), "%.1f %s", cs, metric ? "km/h" : "mph");
                snprintf(sbuf, sizeof(sbuf), "Stimp %.0f", cfg_.green_stimp);
                break;
            }
        }
        lv_label_set_text(lbl_s_val_[i], vbuf);
        lv_obj_set_style_text_color(lbl_s_val_[i], lv_color_hex(col), 0);
        lv_label_set_text(lbl_s_sub_[i], sbuf);
    }
}

void PuttUiLvgl::refreshSettingsLabels() {
    char buf[32];
    lv_label_set_text(lbl_set_units_, cfg_.units == UnitSystem::METRIC ? "Mètric" : "Imperial");
    if (cfg_.units == UnitSystem::METRIC) {
        snprintf(buf, sizeof(buf), "%.0f cm", cfg_.shaft_length_cm);
    } else {
        snprintf(buf, sizeof(buf), "%.1f\"", cfg_.shaft_length_cm / 2.54f);
    }
    lv_label_set_text(lbl_set_len_, buf);
    lv_label_set_text(lbl_set_hand_, cfg_.handedness == Handedness::RIGHT_HANDED ? "Dretà" : "Esquerrà");
    snprintf(buf, sizeof(buf), "%.0f", cfg_.green_stimp);
    lv_label_set_text(lbl_set_stimp_, buf);
    snprintf(buf, sizeof(buf), "%u%%", battery_pct_);
    lv_label_set_text(lbl_set_batt_, buf);
}

void PuttUiLvgl::updatePageChrome() {
    lv_label_set_text(lbl_bottom_, SCREEN_TITLES[active_screen_]);

    if (active_screen_ == 0) {
        lv_label_set_text(lbl_top_meta_, "Nivellament i posició");
    } else {
        char buf[24];
        snprintf(buf, sizeof(buf), "%u putts", last_stats_.total_putts);
        lv_label_set_text(lbl_top_meta_, buf);
    }

    for (uint8_t i = 0; i < NUM_SCREENS; ++i) {
        lv_obj_set_style_bg_color(page_dots_[i],
            lv_color_hex(i == active_screen_ ? COL_GREEN : 0x2F353D), 0);
    }

    if (active_screen_ != 0 && has_putt_) {
        const bool good = (fabsf(last_putt_.face_angle_deg) <= 0.6f && fabsf(last_putt_.tempo_ratio - 2.0f) <= 0.25f);
        lv_obj_set_style_arc_color(arc_status_, lv_color_hex(good ? COL_GREEN : COL_AMBER), LV_PART_INDICATOR);
    }
}

void PuttUiLvgl::goToScreen(uint8_t idx, bool animate) {
    if (idx >= NUM_SCREENS) return;
    active_screen_ = idx;
    lv_obj_set_tile_id(tileview_, idx, 0, animate ? LV_ANIM_ON : LV_ANIM_OFF);
    updatePageChrome();
}

void PuttUiLvgl::notifyConfigChanged() {
    refreshSettingsLabels();
    refreshAllDataScreens();
    if (on_cfg_change_) {
        on_cfg_change_(cfg_);
    }
}

// =============================================================================
// CALLBACKS D'EVENTS LVGL
// =============================================================================

void PuttUiLvgl::onTileChanged(lv_event_t* e) {
    auto* self = static_cast<PuttUiLvgl*>(lv_event_get_user_data(e));
    lv_obj_t* act = lv_tileview_get_tile_act(self->tileview_);
    for (uint8_t i = 0; i < NUM_SCREENS; ++i) {
        if (self->tiles_[i] == act) {
            self->active_screen_ = i;
            self->updatePageChrome();
            break;
        }
    }
}

void PuttUiLvgl::onStatSlotClicked(lv_event_t* e) {
    auto* self = static_cast<PuttUiLvgl*>(lv_event_get_user_data(e));
    lv_obj_t* target = lv_event_get_target(e);
    const uint8_t slot = static_cast<uint8_t>(reinterpret_cast<uintptr_t>(lv_obj_get_user_data(target)));
    if (slot < 4) {
        self->stat_slots_[slot] = (self->stat_slots_[slot] + 1) % 8;
        if (self->has_putt_) self->refreshStatsCells();
    }
}

void PuttUiLvgl::onReplayPlayClicked(lv_event_t* e) {
    auto* self = static_cast<PuttUiLvgl*>(lv_event_get_user_data(e));
    self->replay_playing_ = !self->replay_playing_;
    lv_label_set_text(self->lbl_rep_play_, self->replay_playing_ ? "||" : ">");
}

void PuttUiLvgl::onReplaySpeedClicked(lv_event_t* e) {
    auto* self = static_cast<PuttUiLvgl*>(lv_event_get_user_data(e));
    self->replay_half_spd_ = !self->replay_half_spd_;
    lv_label_set_text(self->lbl_rep_spd_, self->replay_half_spd_ ? "0.5x" : "1.0x");
}

void PuttUiLvgl::onReplayTimer(lv_timer_t* t) {
    auto* self = static_cast<PuttUiLvgl*>(t->user_data);
    if (self->active_screen_ != 3 || !self->replay_playing_ || self->replay_pts_count_ < 2) {
        return;
    }
    const uint8_t inc = self->replay_half_spd_ ? 1 : 2;
    self->replay_step_ = (self->replay_step_ + inc) % self->replay_pts_count_;
    const lv_point_t& pt = self->replay_pts_[self->replay_step_];
    lv_obj_set_pos(self->obj_rep_head_, pt.x - 5, pt.y - 19);
}

void PuttUiLvgl::onStimpClicked(lv_event_t* e) {
    auto* self = static_cast<PuttUiLvgl*>(lv_event_get_user_data(e));
    self->cfg_.green_stimp = (self->cfg_.green_stimp >= 13.0f) ? 8.0f : (self->cfg_.green_stimp + 1.0f);
    self->notifyConfigChanged();
}

void PuttUiLvgl::onSettingClicked(lv_event_t* e) {
    auto* self = static_cast<PuttUiLvgl*>(lv_event_get_user_data(e));
    lv_obj_t* target = lv_event_get_target(e);
    const uint8_t row = static_cast<uint8_t>(reinterpret_cast<uintptr_t>(lv_obj_get_user_data(target)));

    switch (row) {
        case 0: // Unitats
            self->cfg_.units = (self->cfg_.units == UnitSystem::METRIC) ? UnitSystem::IMPERIAL : UnitSystem::METRIC;
            break;
        case 1: // Longitud putter (81..93 cm)
            self->cfg_.shaft_length_cm = (self->cfg_.shaft_length_cm >= 92.0f) ? 81.0f : (self->cfg_.shaft_length_cm + 2.0f);
            break;
        case 2: // Dretà / Esquerrà
            self->cfg_.handedness = (self->cfg_.handedness == Handedness::RIGHT_HANDED)
                                        ? Handedness::LEFT_HANDED
                                        : Handedness::RIGHT_HANDED;
            break;
        case 3: // Stimp
            self->cfg_.green_stimp = (self->cfg_.green_stimp >= 13.0f) ? 8.0f : (self->cfg_.green_stimp + 1.0f);
            break;
    }
    self->notifyConfigChanged();
}
