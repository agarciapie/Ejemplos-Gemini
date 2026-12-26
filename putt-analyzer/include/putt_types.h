#pragma once

#include <stdint.h>
#include "putt_config.h"

// =============================================================================
// Tipus de dades compartits entre el motor IMU (Core 1) i la UI LVGL (Core 0)
// =============================================================================

struct ImuSample {
    uint32_t timestamp_ms;
    float ax_g;     // Acceleració en g (eix +X cap a l'objectiu)
    float ay_g;     // Acceleració en g (eix +Y cap al taló / jugador)
    float az_g;     // Acceleració en g (eix +Z amunt per la varilla)
    float gx_dps;   // Velocitat angular en °/s (inclinació lateral)
    float gy_dps;   // Velocitat angular en °/s (balanceig enrere/endavant)
    float gz_dps;   // Velocitat angular en °/s (rotació de la cara del pal)
};

enum class PuttState : uint8_t {
    IDLE = 0,           // Pal en moviment lliure / caminant
    ADDRESS_READY,      // Pal quiet > 500 ms: cara 0.0° bloquejada, llest per colpejar
    BACKSTROKE,         // Moviment enrere
    TOP_PAUSE,          // Pausa / transició al punt més alt
    FORWARD_STROKE,     // Acceleració cap a la bola
    FOLLOW_THROUGH,     // Recorregut posterior a l'impacte
    COOLDOWN            // Petita pausa després de calcular les mètriques
};

enum class PathDirection : uint8_t {
    STRAIGHT = 0,       // Recta
    IN_TO_OUT = 1,      // Dins-Fora
    OUT_TO_IN = 2       // Fora-Dins
};

// Estat en temps real per a la pantalla "Preparació" (nivellament i posició)
struct SetupStatus {
    float pitch_pct;        // Pendent pujada (+) / baixada (-) en %
    float roll_pct;         // Caiguda lateral dreta (+) / esquerra (-) en %
    float lie_deg;          // Angle de lie estimat (°)
    bool  is_steady;        // True quan el pal porta >= ADDRESS_STILL_MS quiet
    PuttState state;        // Estat actual de la màquina d'estats
};

struct ReplayPoint {
    float x_cm;             // Posició al llarg de la línia objectiu (+ endavant, - enrere)
    float y_cm;             // Desviació lateral (+ dins/taló, - fora/punta)
    float face_deg;         // Angle de la cara en aquest punt
};

static constexpr uint8_t REPLAY_MAX_POINTS = 64;

// Resultat complet d'un putt analitzat
struct PuttMetrics {
    uint32_t putt_id;
    bool     valid;

    // Orientació i trajectòria
    float         face_angle_deg;   // + Oberta, - Tancada, ~0 Quadrada
    PathDirection path_dir;
    float         path_angle_deg;   // Angle de la trajectòria a l'impacte

    // Temps i ritme
    uint16_t back_time_ms;
    uint16_t pause_top_ms;
    uint16_t forward_time_ms;
    float    tempo_ratio;           // back_time / forward_time (ideal ~2.0)

    // Recorregut i velocitat
    float    back_length_cm;
    float    follow_length_cm;
    float    length_ratio;          // follow / back
    float    club_speed_kmh;        // Velocitat del cap del pal a l'impacte
    float    est_ball_speed_kmh;    // Velocitat estimada de sortida de bola
    float    est_roll_m;            // Distància estimada de rodament (segons Stimp)

    // Estimació del punt d'impacte
    float    strike_toe_mm;         // + punta (toe), - taló (heel)
    float    strike_height_mm;      // + alt, - baix

    // Trajectòria reduïda per a la pantalla "Repetició" (2D)
    uint8_t     replay_count;
    ReplayPoint replay[REPLAY_MAX_POINTS];
};

// Estadístiques acumulades dels últims N putts (p. ex. Últims 10)
struct SessionStats {
    uint16_t total_putts;
    float avg_face_deg,   std_face_deg;
    float avg_tempo,      std_tempo;
    float avg_back_cm,    std_back_cm;
    float avg_follow_cm,  std_follow_cm;
    float avg_strike_mm,  std_strike_mm;
    uint8_t consistency_score; // 0..99
};
