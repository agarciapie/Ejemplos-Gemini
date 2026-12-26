#pragma once

#include <lvgl.h>
#include "putt_types.h"

// =============================================================================
// Interfície gràfica LVGL 8.4 (466x466 AMOLED circular) — 100% en català
// =============================================================================

using ConfigChangedCallback = void (*)(const PutterConfig& new_cfg);

class PuttUiLvgl {
public:
    void init(const PutterConfig& cfg, ConfigChangedCallback on_cfg_change = nullptr);

    // Actualitzacions des de Core 0 (uiTask)
    void updateSetup(const SetupStatus& setup);
    void updatePutt(const PuttMetrics& last, const SessionStats& stats,
                    const PuttMetrics* history, uint16_t history_count);
    void updateBattery(uint8_t percent);

    // Navegació programàtica (0..8)
    void goToScreen(uint8_t idx, bool animate = true);

private:
    static constexpr uint8_t NUM_SCREENS = 9;
    static constexpr uint8_t STRIKE_MAX_DOTS = 10;

    PutterConfig          cfg_{};
    ConfigChangedCallback on_cfg_change_ = nullptr;
    uint8_t               active_screen_ = 1; // Arrenca a "Resum"
    uint8_t               battery_pct_   = 100;

    // Còpia local de l'últim putt i estadístiques per refrescar en canviar unitats
    PuttMetrics  last_putt_{};
    SessionStats last_stats_{};
    bool         has_putt_ = false;

    // Slots personalitzables de "Resum" (0..7)
    uint8_t stat_slots_[4] = { 0, 1, 2, 3 };

    // Estat animació Repetició 2D
    bool     replay_playing_ = true;
    bool     replay_half_spd_ = true;
    uint8_t  replay_step_ = 0;
    lv_point_t replay_pts_[REPLAY_MAX_POINTS]{};
    uint8_t  replay_pts_count_ = 0;

    // Elements persistents (overlay superior i inferior)
    lv_obj_t* tileview_      = nullptr;
    lv_obj_t* tiles_[NUM_SCREENS]{};
    lv_obj_t* arc_status_    = nullptr;
    lv_obj_t* lbl_top_meta_  = nullptr;
    lv_obj_t* lbl_bottom_    = nullptr;
    lv_obj_t* page_dots_[NUM_SCREENS]{};

    // Pantalla 0: Preparació
    lv_obj_t* lvl_bubble_    = nullptr;
    lv_obj_t* lbl_pitch_     = nullptr;
    lv_obj_t* lbl_roll_      = nullptr;
    lv_obj_t* lbl_lie_       = nullptr;
    lv_obj_t* lbl_ready_     = nullptr;

    // Pantalla 1: Resum (4 stats)
    lv_obj_t* lbl_s_title_[4]{};
    lv_obj_t* lbl_s_val_[4]{};
    lv_obj_t* lbl_s_sub_[4]{};

    // Pantalla 2: Angle de cara
    lv_obj_t* lbl_face_big_   = nullptr;
    lv_obj_t* lbl_face_state_ = nullptr;
    lv_obj_t* lbl_face_tempo_ = nullptr;
    lv_obj_t* line_face_aim_  = nullptr;
    lv_point_t face_aim_pts_[2]{};

    // Pantalla 3: Repetició 2D
    lv_obj_t* lbl_rep_face_   = nullptr;
    lv_obj_t* lbl_rep_path_   = nullptr;
    lv_obj_t* line_rep_trace_ = nullptr;
    lv_obj_t* obj_rep_head_   = nullptr;
    lv_obj_t* lbl_rep_play_   = nullptr;
    lv_obj_t* lbl_rep_spd_    = nullptr;
    lv_timer_t* replay_timer_ = nullptr;

    // Pantalla 4: Ritme
    lv_obj_t* lbl_tmp_ratio_  = nullptr;
    lv_obj_t* lbl_tmp_ms_     = nullptr;
    lv_obj_t* lbl_tmp_badge_  = nullptr;
    lv_obj_t* obj_tmp_dot_    = nullptr;

    // Pantalla 5: Recorregut
    lv_obj_t* lbl_len_follow_ = nullptr;
    lv_obj_t* lbl_len_f_sub_  = nullptr;
    lv_obj_t* lbl_len_back_   = nullptr;
    lv_obj_t* lbl_len_b_sub_  = nullptr;
    lv_obj_t* bar_len_follow_ = nullptr;
    lv_obj_t* bar_len_back_   = nullptr;
    lv_obj_t* lbl_len_ratio_  = nullptr;
    lv_obj_t* lbl_len_cons_   = nullptr;

    // Pantalla 6: Rodament
    lv_obj_t* lbl_roll_spd_   = nullptr;
    lv_obj_t* lbl_roll_dist_  = nullptr;
    lv_obj_t* lbl_roll_stimp_ = nullptr;

    // Pantalla 7: Impacte (est.)
    lv_obj_t* strike_dots_[STRIKE_MAX_DOTS]{};
    lv_obj_t* lbl_str_toe_    = nullptr;
    lv_obj_t* lbl_str_hgt_    = nullptr;

    // Pantalla 8: Ajustos
    lv_obj_t* lbl_set_units_  = nullptr;
    lv_obj_t* lbl_set_len_    = nullptr;
    lv_obj_t* lbl_set_hand_   = nullptr;
    lv_obj_t* lbl_set_stimp_  = nullptr;
    lv_obj_t* lbl_set_batt_   = nullptr;

    // Constructors de cada pantalla
    void buildOverlay(lv_obj_t* parent);
    void buildSetupTile(lv_obj_t* parent);
    void buildStatsTile(lv_obj_t* parent);
    void buildFaceTile(lv_obj_t* parent);
    void buildReplayTile(lv_obj_t* parent);
    void buildTempoTile(lv_obj_t* parent);
    void buildLengthTile(lv_obj_t* parent);
    void buildRollTile(lv_obj_t* parent);
    void buildStrikeTile(lv_obj_t* parent);
    void buildSettingsTile(lv_obj_t* parent);

    void refreshAllDataScreens();
    void refreshStatsCells();
    void refreshSettingsLabels();
    void updatePageChrome();
    void notifyConfigChanged();

    // Callbacks estàtics d'LVGL
    static void onTileChanged(lv_event_t* e);
    static void onStatSlotClicked(lv_event_t* e);
    static void onReplayPlayClicked(lv_event_t* e);
    static void onReplaySpeedClicked(lv_event_t* e);
    static void onReplayTimer(lv_timer_t* t);
    static void onStimpClicked(lv_event_t* e);
    static void onSettingClicked(lv_event_t* e);
};
