#pragma once

#include "putt_types.h"

// =============================================================================
// Motor DSP del Putt (100% C++ portable: funciona a l'ESP32-S3 i al PC)
// =============================================================================

class PuttEngine {
public:
    explicit PuttEngine(const PutterConfig& cfg = PutterConfig{});

    void setConfig(const PutterConfig& cfg);
    const PutterConfig& getConfig() const { return cfg_; }
    void resetSession();

    // Alimenta el motor amb una nova mostra de l'IMU (a ~500 Hz).
    // Retorna true en el moment exacte en què es completa un nou putt vàlid.
    bool update(const ImuSample& raw);

    // Consultes per a la UI
    SetupStatus getSetupStatus() const { return setup_; }
    const PuttMetrics& getLastPutt() const { return last_putt_; }
    SessionStats getSessionStats(uint8_t window = 10) const;
    uint16_t getHistoryCount() const { return history_count_; }
    const PuttMetrics& getHistoryItem(uint16_t idx) const;

    // Recàlcul ràpid del rodament estimat quan l'usuari canvia el Stimp als ajustos
    static float estimateRollMeters(float ball_speed_kmh, float stimp);

private:
    static constexpr uint16_t MAX_STROKE_SAMPLES = IMU_RING_BUFFER_LEN; // 1500 mostres (3s @ 500Hz)
    static constexpr uint16_t HISTORY_CAPACITY   = 32;

    PutterConfig cfg_;
    SetupStatus  setup_{};
    PuttState    state_ = PuttState::IDLE;

    // Calibratge dinàmic de zero (bias) durant la quietud a l'address
    float bias_gx_ = 0.0f;
    float bias_gy_ = 0.0f;
    float bias_gz_ = 0.0f;
    float acc_fx_  = 0.0f;
    float acc_fy_  = 0.0f;
    float acc_fz_  = 1.0f;

    uint32_t steady_start_ms_  = 0;
    uint32_t state_enter_ms_   = 0;
    uint32_t impact_ms_        = 0;
    bool     impact_detected_  = false;

    // Buffer de mostres del cop en curs
    ImuSample stroke_buf_[MAX_STROKE_SAMPLES];
    uint16_t  stroke_len_ = 0;

    // Índexs clau dins de stroke_buf_
    uint16_t idx_back_start_ = 0;
    uint16_t idx_top_start_  = 0;
    uint16_t idx_fwd_start_  = 0;
    uint16_t idx_impact_     = 0;

    PuttMetrics last_putt_{};
    PuttMetrics history_[HISTORY_CAPACITY];
    uint16_t    history_count_ = 0;
    uint32_t    putt_counter_  = 0;

    void updateLeveling(const ImuSample& s);
    bool finalizeStroke();
    void pushHistory(const PuttMetrics& m);
};
