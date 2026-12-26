#include <assert.h>
#include <math.h>
#include <stdio.h>
#include "putt_engine.h"

namespace {

constexpr float PI = 3.14159265358979323846f;

// Genera una seqüència sintètica a 500 Hz (dt = 2 ms) d'un putt realista
bool feedSyntheticPutt(
    PuttEngine& engine,
    uint32_t& t_ms,
    float back_time_s,
    float pause_s,
    float fwd_time_s,
    float follow_s,
    float peak_back_gy_dps,
    float peak_fwd_gy_dps,
    float target_face_open_deg,
    float lateral_gx_dps,
    float impact_torque_gz_dps,
    float gyro_bias_z = 0.35f
) {
    constexpr uint32_t dt_ms = 2; // 500 Hz
    bool detected = false;

    // 1. Fase de quietud (Address: 650 ms) amb petit bias de giroscopi
    for (uint32_t elapsed = 0; elapsed < 650; elapsed += dt_ms) {
        ImuSample s{ t_ms, 0.015f, -0.010f, 1.0f, 0.12f, -0.08f, gyro_bias_z };
        engine.update(s);
        t_ms += dt_ms;
    }

    // 2. Backstroke (ona sinusoidal positiva de gy)
    const uint32_t back_steps = static_cast<uint32_t>((back_time_s * 1000.0f) / dt_ms);
    for (uint32_t i = 0; i < back_steps; ++i) {
        const float u  = static_cast<float>(i) / static_cast<float>(back_steps);
        const float gy = peak_back_gy_dps * sinf(PI * u);
        // Obrir la cara (+deg) correspon a -gz integrat
        const float gz = -(target_face_open_deg / (back_time_s + fwd_time_s)) + gyro_bias_z;
        ImuSample s{ t_ms, 0.0f, 0.0f, 1.0f, 0.12f + lateral_gx_dps * 0.5f, -0.08f + gy, gz };
        engine.update(s);
        t_ms += dt_ms;
    }

    // 3. Pausa al punt més alt
    const uint32_t pause_steps = static_cast<uint32_t>((pause_s * 1000.0f) / dt_ms);
    for (uint32_t i = 0; i < pause_steps; ++i) {
        ImuSample s{ t_ms, 0.0f, 0.0f, 1.0f, 0.12f, -0.08f, gyro_bias_z };
        engine.update(s);
        t_ms += dt_ms;
    }

    // 4. Forward stroke (acceleració cap a la bola: gy negatiu)
    const uint32_t fwd_steps = static_cast<uint32_t>((fwd_time_s * 1000.0f) / dt_ms);
    for (uint32_t i = 0; i < fwd_steps; ++i) {
        const float u  = static_cast<float>(i) / static_cast<float>(fwd_steps);
        const float gy = -peak_fwd_gy_dps * sinf(0.5f * PI * u); // Velocitat màxima a l'impacte
        const float gz = -(target_face_open_deg / (back_time_s + fwd_time_s)) + gyro_bias_z;
        ImuSample s{ t_ms, 0.0f, 0.0f, 1.0f, 0.12f + lateral_gx_dps, -0.08f + gy, gz };
        engine.update(s);
        t_ms += dt_ms;
    }

    // 5. Instant d'impacte (pic sec d'acceleració + pic de torsió gz si és descentrat)
    for (int i = 0; i < 4; ++i) {
        const float shock = (i == 1) ? 3.2f : 1.3f;
        const float torque = (i == 1) ? impact_torque_gz_dps : (impact_torque_gz_dps * 0.3f);
        ImuSample s{ t_ms, -shock, 0.0f, 1.0f, 0.12f + lateral_gx_dps, -0.08f - peak_fwd_gy_dps * 0.9f, gyro_bias_z + torque };
        if (engine.update(s)) detected = true;
        t_ms += dt_ms;
    }

    // 6. Follow-through fins aturar-se
    const uint32_t follow_steps = static_cast<uint32_t>((follow_s * 1000.0f) / dt_ms);
    for (uint32_t i = 0; i < follow_steps; ++i) {
        const float u  = static_cast<float>(i) / static_cast<float>(follow_steps);
        const float gy = -peak_fwd_gy_dps * 0.85f * cosf(0.5f * PI * u);
        ImuSample s{ t_ms, 0.0f, 0.0f, 1.0f, 0.12f, -0.08f + gy, gyro_bias_z };
        if (engine.update(s)) detected = true;
        t_ms += dt_ms;
    }

    // 7. Cooldown (800 ms quiet)
    for (uint32_t elapsed = 0; elapsed < 800; elapsed += dt_ms) {
        ImuSample s{ t_ms, 0.0f, 0.0f, 1.0f, 0.12f, -0.08f, gyro_bias_z };
        if (engine.update(s)) detected = true;
        t_ms += dt_ms;
    }

    return detected;
}

const char* pathName(PathDirection d) {
    switch (d) {
        case PathDirection::STRAIGHT:  return "Recta";
        case PathDirection::IN_TO_OUT: return "Dins-Fora";
        case PathDirection::OUT_TO_IN: return "Fora-Dins";
    }
    return "?";
}

} // namespace

int main() {
    PutterConfig cfg; // Mètric per defecte: 86.36 cm, Stimp 10, Dretà
    PuttEngine engine(cfg);
    uint32_t t_ms = 0;

    printf("=== Banc de Proves PuttEngine (500 Hz IMU sintetica) ===\n\n");

    // TEST 1: Putt perfecte (cara quadrada, ritme ~2.0:1, impacte al centre)
    bool ok1 = feedSyntheticPutt(engine, t_ms, 0.54f, 0.10f, 0.27f, 0.34f, 48.0f, 82.0f, 0.1f, 0.0f, 0.0f);
    assert(ok1);
    const PuttMetrics p1 = engine.getLastPutt();
    printf("[Test 1 - Putt perfecte]\n");
    printf("  Cara: %+.2f deg | Trajectoria: %s | Ritme: %.2f:1 (%u/%u ms, pausa %u ms)\n",
           p1.face_angle_deg, pathName(p1.path_dir), p1.tempo_ratio,
           p1.back_time_ms, p1.forward_time_ms, p1.pause_top_ms);
    printf("  Enrere: %.1f cm | Endavant: %.1f cm | Vel. pal: %.1f km/h | Rodament: %.2f m | Impacte: %+.1f mm | Replay pts: %u\n\n",
           p1.back_length_cm, p1.follow_length_cm, p1.club_speed_kmh, p1.est_roll_m, p1.strike_toe_mm, p1.replay_count);
    assert(fabsf(p1.face_angle_deg - 0.1f) < 0.35f);
    assert(p1.path_dir == PathDirection::STRAIGHT);
    assert(p1.tempo_ratio > 1.75f && p1.tempo_ratio < 2.25f);
    assert(p1.replay_count == REPLAY_MAX_POINTS);

    // TEST 2: Cara oberta (+1.8 deg) + impacte al talo (torsio positiva -> strike negatiu)
    bool ok2 = feedSyntheticPutt(engine, t_ms, 0.52f, 0.09f, 0.26f, 0.32f, 46.0f, 80.0f, 1.8f, -5.0f, +85.0f);
    assert(ok2);
    const PuttMetrics p2 = engine.getLastPutt();
    printf("[Test 2 - Cara oberta + Impacte al talo]\n");
    printf("  Cara: %+.2f deg | Trajectoria: %s (%.1f deg) | Impacte: %+.1f mm\n\n",
           p2.face_angle_deg, pathName(p2.path_dir), p2.path_angle_deg, p2.strike_toe_mm);
    assert(p2.face_angle_deg > 1.2f);
    assert(p2.strike_toe_mm < -5.0f);

    // TEST 3: Estadistiques de sessio
    const SessionStats st = engine.getSessionStats(10);
    printf("[Test 3 - Sessio]\n");
    printf("  Putts totals: %u | Mitj. cara: %+.2f deg (+/-%.2f) | Consistencia: %u\n\n",
           st.total_putts, st.avg_face_deg, st.std_face_deg, st.consistency_score);
    assert(st.total_putts == 2);

    printf("TOTS ELS TESTS HAN PASSAT CORRECTAMENT!\n");
    return 0;
}
