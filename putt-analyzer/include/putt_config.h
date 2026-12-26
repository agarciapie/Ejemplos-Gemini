#pragma once

#include <stdint.h>

// =============================================================================
// Configuració per defecte del projecte Putt Analyzer
// =============================================================================

enum class UnitSystem : uint8_t {
    METRIC = 0,     // cm, m, mm, km/h (per defecte)
    IMPERIAL = 1    // in, ft, mm, mph
};

enum class Handedness : uint8_t {
    RIGHT_HANDED = 0,
    LEFT_HANDED = 1
};

struct PutterConfig {
    UnitSystem units        = UnitSystem::METRIC;
    Handedness handedness   = Handedness::RIGHT_HANDED;
    float shaft_length_cm   = 86.36f;   // 34 polzades estàndard
    float target_lie_deg    = 70.0f;    // Angle de lie habitual d'un putter
    float target_tempo      = 2.0f;     // Ràtio ideal Back / Forward (2.0:1)
    float green_stimp       = 10.0f;    // Velocitat de green (Stimpmeter)
    uint8_t brightness_pct  = 85;       // Brillantor pantalla AMOLED (%)
};

// --- Paràmetres del motor IMU en temps real (Core 1) ---
#define IMU_SAMPLE_RATE_HZ      500     // 500 Hz (2 ms per mostra)
#define IMU_RING_BUFFER_SEC     3       // Finestra de 3 segons en memòria
#define IMU_RING_BUFFER_LEN     (IMU_SAMPLE_RATE_HZ * IMU_RING_BUFFER_SEC)

// --- Llindars inicials (a ajustar empíricament a la Fase 5) ---
#define ADDRESS_STILL_MS        500     // Temps quiet per bloquejar el 0.0° (Ready)
#define ADDRESS_GYRO_THRESH_DPS 1.5f    // Llindar de quietud (°/s)
#define IMPACT_ACCEL_G_THRESH   1.8f    // Pic mínim de vibració a l'impacte (g)
