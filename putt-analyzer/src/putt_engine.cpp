#include "putt_engine.h"
#include <math.h>
#include <string.h>

namespace {

constexpr float DEG_TO_RAD = 0.017453292519943295f;
constexpr float RAD_TO_DEG = 57.29577951308232f;
constexpr float MS_TO_KMH  = 3.6f;

// Llindars de la màquina d'estats del cop (ajustables a la Fase 5 amb dades reals)
constexpr float BACKSTROKE_START_GY_DPS = 12.0f;  // Inici de pujada enrere
constexpr float TOP_PAUSE_GY_DPS        = 4.0f;   // Velocitat baixa al punt mort superior
constexpr float FWD_STROKE_GY_DPS       = -10.0f; // Inici baixada cap a la bola
constexpr float FOLLOW_STOP_GY_DPS      = 5.0f;   // Fi del follow-through
constexpr uint32_t MAX_FOLLOW_MS        = 550;    // Finestra màxima post-impacte
constexpr uint32_t COOLDOWN_MS          = 700;    // Pausa entre putts

inline float clampf(float v, float lo, float hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

inline float absf(float v) {
    return v < 0.0f ? -v : v;
}

} // namespace

PuttEngine::PuttEngine(const PutterConfig& cfg) : cfg_(cfg) {
    resetSession();
}

void PuttEngine::setConfig(const PutterConfig& cfg) {
    cfg_ = cfg;
    // Recalcula el rodament de l'últim putt si ha canviat el Stimp
    if (last_putt_.valid) {
        last_putt_.est_roll_m = estimateRollMeters(last_putt_.est_ball_speed_kmh, cfg_.green_stimp);
    }
}

void PuttEngine::resetSession() {
    state_ = PuttState::IDLE;
    steady_start_ms_ = 0;
    state_enter_ms_  = 0;
    impact_ms_       = 0;
    impact_detected_ = false;
    stroke_len_      = 0;
    history_count_   = 0;
    putt_counter_    = 0;
    memset(&last_putt_, 0, sizeof(last_putt_));
    memset(&setup_, 0, sizeof(setup_));
}

float PuttEngine::estimateRollMeters(float ball_speed_kmh, float stimp) {
    const float v_ms = ball_speed_kmh / MS_TO_KMH;
    const float dist = 0.89f * v_ms * v_ms * (stimp / 10.0f);
    return dist < 0.2f ? 0.2f : dist;
}

void PuttEngine::updateLeveling(const ImuSample& s) {
    // Filtre passa-baix suau per estabilitzar la lectura de gravetat (nivell digital)
    constexpr float alpha = 0.06f;
    acc_fx_ = acc_fx_ + alpha * (s.ax_g - acc_fx_);
    acc_fy_ = acc_fy_ + alpha * (s.ay_g - acc_fy_);
    acc_fz_ = acc_fz_ + alpha * (s.az_g - acc_fz_);

    const float norm_z = absf(acc_fz_) < 0.2f ? 0.2f : acc_fz_;
    // Pendent pujada/baixada (%) i caiguda lateral (%)
    setup_.pitch_pct = clampf((acc_fx_ / norm_z) * 100.0f, -15.0f, 15.0f);
    setup_.roll_pct  = clampf((acc_fy_ / norm_z) * 100.0f, -15.0f, 15.0f);

    // Angle de lie estimat al voltant de l'objectiu configurat (p. ex. 70°)
    const float tilt_y_deg = atan2f(acc_fy_, norm_z) * RAD_TO_DEG;
    setup_.lie_deg = clampf(cfg_.target_lie_deg + tilt_y_deg, 55.0f, 85.0f);
    setup_.state   = state_;
}

bool PuttEngine::update(const ImuSample& raw) {
    // Normalització de signe segons dretà (+1) o esquerrà (-1)
    const float h = (cfg_.handedness == Handedness::RIGHT_HANDED) ? 1.0f : -1.0f;
    ImuSample s = raw;
    s.ax_g   *= h;
    s.gy_dps *= h;
    s.gz_dps *= h;

    updateLeveling(s);

    const float gx = s.gx_dps - bias_gx_;
    const float gy = s.gy_dps - bias_gy_;
    const float gz = s.gz_dps - bias_gz_;
    const float gyro_mag = sqrtf(gx * gx + gy * gy + gz * gz);

    switch (state_) {
        case PuttState::IDLE: {
            // Comprovem si el pal es manté quiet (Address)
            const float raw_gyro_mag = sqrtf(s.gx_dps * s.gx_dps + s.gy_dps * s.gy_dps + s.gz_dps * s.gz_dps);
            if (raw_gyro_mag < ADDRESS_GYRO_THRESH_DPS + 2.0f) {
                if (steady_start_ms_ == 0) {
                    steady_start_ms_ = s.timestamp_ms;
                    bias_gx_ = s.gx_dps;
                    bias_gy_ = s.gy_dps;
                    bias_gz_ = s.gz_dps;
                } else {
                    // Mitjana exponencial del bias del giroscopi mentre està quiet
                    bias_gx_ = 0.92f * bias_gx_ + 0.08f * s.gx_dps;
                    bias_gy_ = 0.92f * bias_gy_ + 0.08f * s.gy_dps;
                    bias_gz_ = 0.92f * bias_gz_ + 0.08f * s.gz_dps;

                    if ((s.timestamp_ms - steady_start_ms_) >= ADDRESS_STILL_MS) {
                        state_           = PuttState::ADDRESS_READY;
                        state_enter_ms_  = s.timestamp_ms;
                        setup_.is_steady = true;
                        setup_.state     = state_;
                    }
                }
            } else {
                steady_start_ms_ = 0;
                setup_.is_steady = false;
            }
            return false;
        }

        case PuttState::ADDRESS_READY: {
            // Mentre segueix quiet, refinem el bias; quan inicia backstroke (gy > llindar), enregistrem!
            if (gyro_mag < ADDRESS_GYRO_THRESH_DPS) {
                bias_gx_ = 0.96f * bias_gx_ + 0.04f * s.gx_dps;
                bias_gy_ = 0.96f * bias_gy_ + 0.04f * s.gy_dps;
                bias_gz_ = 0.96f * bias_gz_ + 0.04f * s.gz_dps;
            } else if (gy > BACKSTROKE_START_GY_DPS) {
                state_           = PuttState::BACKSTROKE;
                state_enter_ms_  = s.timestamp_ms;
                stroke_len_      = 0;
                idx_back_start_  = 0;
                idx_top_start_   = 0;
                idx_fwd_start_   = 0;
                idx_impact_      = 0;
                impact_detected_ = false;
                setup_.is_steady = false;
                setup_.state     = state_;

                ImuSample cal = s;
                cal.gx_dps = gx; cal.gy_dps = gy; cal.gz_dps = gz;
                stroke_buf_[stroke_len_++] = cal;
            } else if (gyro_mag > 35.0f) {
                // Moviment brusc no compatible amb backstroke (p. ex. aixecar el pal)
                state_ = PuttState::IDLE;
                steady_start_ms_ = 0;
                setup_.is_steady = false;
            }
            return false;
        }

        case PuttState::BACKSTROKE:
        case PuttState::TOP_PAUSE:
        case PuttState::FORWARD_STROKE:
        case PuttState::FOLLOW_THROUGH: {
            if (stroke_len_ >= MAX_STROKE_SAMPLES) {
                // Temps esgotat sense completar un putt vàlid
                state_ = PuttState::IDLE;
                steady_start_ms_ = 0;
                return false;
            }

            ImuSample cal = s;
            cal.gx_dps = gx; cal.gy_dps = gy; cal.gz_dps = gz;
            const uint16_t cur_idx = stroke_len_;
            stroke_buf_[stroke_len_++] = cal;

            if (state_ == PuttState::BACKSTROKE) {
                if (gy < TOP_PAUSE_GY_DPS && (s.timestamp_ms - state_enter_ms_) > 120) {
                    idx_top_start_  = cur_idx;
                    state_          = PuttState::TOP_PAUSE;
                    state_enter_ms_ = s.timestamp_ms;
                }
            } else if (state_ == PuttState::TOP_PAUSE) {
                if (gy < FWD_STROKE_GY_DPS) {
                    idx_fwd_start_  = cur_idx;
                    state_          = PuttState::FORWARD_STROKE;
                    state_enter_ms_ = s.timestamp_ms;
                } else if ((s.timestamp_ms - state_enter_ms_) > 600) {
                    // Pausa massa llarga: no és un putt continu
                    state_ = PuttState::IDLE;
                    steady_start_ms_ = 0;
                }
            } else if (state_ == PuttState::FORWARD_STROKE) {
                // Detecció del pic de vibració de l'impacte amb la bola
                const float acc_mag = sqrtf(s.ax_g * s.ax_g + s.ay_g * s.ay_g + s.az_g * s.az_g);
                const float shock_g = absf(acc_mag - 1.0f);

                if (shock_g >= IMPACT_ACCEL_G_THRESH && (s.timestamp_ms - state_enter_ms_) > 80) {
                    idx_impact_      = cur_idx;
                    impact_ms_       = s.timestamp_ms;
                    impact_detected_ = true;
                    state_           = PuttState::FOLLOW_THROUGH;
                    state_enter_ms_  = s.timestamp_ms;
                } else if (gy > -FOLLOW_STOP_GY_DPS && (s.timestamp_ms - state_enter_ms_) > 180) {
                    // Swing de pràctica sense bola: estimem l'impacte al punt de velocitat màxima
                    float min_gy = 0.0f;
                    uint16_t best_idx = idx_fwd_start_;
                    for (uint16_t i = idx_fwd_start_; i < stroke_len_; ++i) {
                        if (stroke_buf_[i].gy_dps < min_gy) {
                            min_gy = stroke_buf_[i].gy_dps;
                            best_idx = i;
                        }
                    }
                    idx_impact_      = best_idx;
                    impact_ms_       = stroke_buf_[best_idx].timestamp_ms;
                    impact_detected_ = true;
                    state_           = PuttState::FOLLOW_THROUGH;
                    state_enter_ms_  = s.timestamp_ms;
                }
            } else if (state_ == PuttState::FOLLOW_THROUGH) {
                const bool stopped = (absf(gy) < FOLLOW_STOP_GY_DPS && (s.timestamp_ms - impact_ms_) > 120);
                const bool timeout = ((s.timestamp_ms - impact_ms_) >= MAX_FOLLOW_MS);
                if (stopped || timeout) {
                    const bool ok = finalizeStroke();
                    state_          = PuttState::COOLDOWN;
                    state_enter_ms_ = s.timestamp_ms;
                    steady_start_ms_ = 0;
                    return ok;
                }
            }
            setup_.state = state_;
            return false;
        }

        case PuttState::COOLDOWN: {
            if ((s.timestamp_ms - state_enter_ms_) >= COOLDOWN_MS) {
                state_ = PuttState::IDLE;
                steady_start_ms_ = 0;
                setup_.state = state_;
            }
            return false;
        }
    }
    return false;
}

bool PuttEngine::finalizeStroke() {
    if (stroke_len_ < 30 || idx_impact_ <= idx_fwd_start_ || idx_top_start_ <= idx_back_start_) {
        return false;
    }

    PuttMetrics m{};
    m.putt_id = ++putt_counter_;
    m.valid   = true;

    // 1. Temps i ritme (Tempo)
    const uint32_t t_back_start = stroke_buf_[idx_back_start_].timestamp_ms;
    const uint32_t t_top_start  = stroke_buf_[idx_top_start_].timestamp_ms;
    const uint32_t t_fwd_start  = stroke_buf_[idx_fwd_start_].timestamp_ms;
    const uint32_t t_impact     = stroke_buf_[idx_impact_].timestamp_ms;

    m.back_time_ms    = static_cast<uint16_t>(t_top_start - t_back_start);
    m.pause_top_ms    = static_cast<uint16_t>(t_fwd_start - t_top_start);
    m.forward_time_ms = static_cast<uint16_t>(t_impact - t_fwd_start);

    if (m.forward_time_ms < 60 || m.back_time_ms < 100) {
        return false; // Cop invàlid / fals positiu
    }
    m.tempo_ratio = static_cast<float>(m.back_time_ms) / static_cast<float>(m.forward_time_ms);

    // 2. Integració cinemàtica del cap del putter (L en metres)
    //    v_x = -L * omega_y,  v_y = +L * omega_x,  face = -integral(omega_z dt)
    const float L_m = cfg_.shaft_length_cm * 0.01f;

    float pos_x_m    = 0.0f;
    float pos_y_m    = 0.0f;
    float face_deg   = 0.0f;
    float min_x_m    = 0.0f;
    float max_x_m    = 0.0f;
    float impact_x_m = 0.0f;

    // Emmagatzemem punts temporals per submostrejar el Replay 2D
    float vx_pre_impact = 0.0f;
    float vy_pre_impact = 0.0f;

    for (uint16_t i = 1; i < stroke_len_; ++i) {
        const float dt = static_cast<float>(stroke_buf_[i].timestamp_ms - stroke_buf_[i - 1].timestamp_ms) * 0.001f;
        if (dt <= 0.0f || dt > 0.05f) continue;

        const float wx_rad = stroke_buf_[i].gx_dps * DEG_TO_RAD;
        const float wy_rad = stroke_buf_[i].gy_dps * DEG_TO_RAD;
        const float vx     = -L_m * wy_rad; // + cap a l'objectiu
        const float vy     =  L_m * wx_rad; // + cap al taló (dins)

        pos_x_m  += vx * dt;
        pos_y_m  += vy * dt;
        face_deg -= stroke_buf_[i].gz_dps * dt; // -gz = obrir la cara (dretà)

        if (i <= idx_fwd_start_ && pos_x_m < min_x_m) {
            min_x_m = pos_x_m;
        }
        if (i == idx_impact_) {
            impact_x_m       = pos_x_m;
            m.face_angle_deg = face_deg;
            // Velocitat just abans de l'impacte (evitem el pic de vibració)
            const uint16_t pre = (i >= 2) ? (i - 2) : i;
            vx_pre_impact = -L_m * (stroke_buf_[pre].gy_dps * DEG_TO_RAD);
            vy_pre_impact =  L_m * (stroke_buf_[pre].gx_dps * DEG_TO_RAD);
        }
        if (i >= idx_impact_ && pos_x_m > max_x_m) {
            max_x_m = pos_x_m;
        }
    }

    // 3. Longituds de recorregut (cm)
    m.back_length_cm   = absf(min_x_m) * 100.0f;
    m.follow_length_cm = absf(max_x_m - impact_x_m) * 100.0f;
    m.length_ratio     = (m.back_length_cm > 1.0f) ? (m.follow_length_cm / m.back_length_cm) : 1.0f;

    // 4. Trajectòria a l'impacte (Path direction)
    if (vx_pre_impact > 0.05f) {
        // +vy és cap al jugador (dins), -vy cap a fora → In-to-Out vol dir venir de dins (+vy -> -vy)
        m.path_angle_deg = atan2f(-vy_pre_impact, vx_pre_impact) * RAD_TO_DEG;
    } else {
        m.path_angle_deg = 0.0f;
    }

    if (absf(m.path_angle_deg) < 1.2f) {
        m.path_dir = PathDirection::STRAIGHT;
    } else if (m.path_angle_deg > 0.0f) {
        m.path_dir = PathDirection::IN_TO_OUT;
    } else {
        m.path_dir = PathDirection::OUT_TO_IN;
    }

    // 5. Velocitat del pal, bola i rodament estimat
    const float club_speed_ms = sqrtf(vx_pre_impact * vx_pre_impact + vy_pre_impact * vy_pre_impact);
    m.club_speed_kmh     = club_speed_ms * MS_TO_KMH;
    m.est_ball_speed_kmh = m.club_speed_kmh * 1.38f; // COR aproximat putter-bola
    m.est_roll_m         = estimateRollMeters(m.est_ball_speed_kmh, cfg_.green_stimp);

    // 6. Estimació del punt d'impacte (Toe / Heel) a partir de la torsió sobtada gz a l'impacte
    //    Impacte al toe (-Y) -> força empeny el toe enrere -> gira en sentit horari -> pic negatiu de gz
    //    Impacte al heel (+Y) -> gira en sentit antihorari -> pic positiu de gz
    const uint16_t win_start = (idx_impact_ > 3) ? (idx_impact_ - 3) : 0;
    const uint16_t win_end   = (idx_impact_ + 6 < stroke_len_) ? (idx_impact_ + 6) : (stroke_len_ - 1);
    const float gz_base      = stroke_buf_[win_start].gz_dps;
    float max_delta_gz       = 0.0f;
    float max_delta_az       = 0.0f;

    for (uint16_t i = win_start; i <= win_end; ++i) {
        const float dgz = stroke_buf_[i].gz_dps - gz_base;
        if (absf(dgz) > absf(max_delta_gz)) max_delta_gz = dgz;
        const float daz = stroke_buf_[i].az_g - 1.0f;
        if (absf(daz) > absf(max_delta_az)) max_delta_az = daz;
    }

    // Factor d'escala inicial (calibrable a la Fase 5 amb cops reals al toe/heel)
    constexpr float TORQUE_DPS_TO_MM = 0.085f;
    m.strike_toe_mm    = clampf(-max_delta_gz * TORQUE_DPS_TO_MM, -25.0f, 25.0f);
    m.strike_height_mm = clampf(max_delta_az * 1.5f, -8.0f, 8.0f);

    // 7. Generació dels punts submostrejats per a la pantalla "Repetició" (2D)
    const uint8_t target_pts = (stroke_len_ < REPLAY_MAX_POINTS)
        ? static_cast<uint8_t>(stroke_len_)
        : REPLAY_MAX_POINTS;
    m.replay_count = target_pts;

    float rx = 0.0f, ry = 0.0f, rf = 0.0f;
    uint8_t out_idx = 0;
    for (uint16_t i = 0; i < stroke_len_; ++i) {
        if (i > 0) {
            const float dt = static_cast<float>(stroke_buf_[i].timestamp_ms - stroke_buf_[i - 1].timestamp_ms) * 0.001f;
            if (dt > 0.0f && dt <= 0.05f) {
                rx += (-L_m * stroke_buf_[i].gy_dps * DEG_TO_RAD) * dt;
                ry += ( L_m * stroke_buf_[i].gx_dps * DEG_TO_RAD) * dt;
                rf -= stroke_buf_[i].gz_dps * dt;
            }
        }
        const uint16_t next_sample = static_cast<uint16_t>(
            (static_cast<uint32_t>(out_idx) * (stroke_len_ - 1)) / (target_pts > 1 ? (target_pts - 1) : 1)
        );
        if (i >= next_sample && out_idx < target_pts) {
            m.replay[out_idx++] = { (rx - impact_x_m) * 100.0f, ry * 100.0f, rf };
        }
    }
    m.replay_count = out_idx;

    last_putt_ = m;
    pushHistory(m);
    return true;
}

void PuttEngine::pushHistory(const PuttMetrics& m) {
    if (history_count_ < HISTORY_CAPACITY) {
        history_[history_count_++] = m;
    } else {
        // Desplacem per mantenir els últims HISTORY_CAPACITY putts
        memmove(&history_[0], &history_[1], sizeof(PuttMetrics) * (HISTORY_CAPACITY - 1));
        history_[HISTORY_CAPACITY - 1] = m;
    }
}

const PuttMetrics& PuttEngine::getHistoryItem(uint16_t idx) const {
    return history_[idx < history_count_ ? idx : (history_count_ > 0 ? history_count_ - 1 : 0)];
}

SessionStats PuttEngine::getSessionStats(uint8_t window) const {
    SessionStats st{};
    st.total_putts = static_cast<uint16_t>(putt_counter_);
    if (history_count_ == 0) return st;

    const uint16_t count = (history_count_ < window) ? history_count_ : window;
    const uint16_t start = history_count_ - count;

    auto calc = [&](auto getter, float& avg_out, float& std_out) {
        float sum = 0.0f;
        for (uint16_t i = start; i < history_count_; ++i) sum += getter(history_[i]);
        avg_out = sum / static_cast<float>(count);

        float var = 0.0f;
        for (uint16_t i = start; i < history_count_; ++i) {
            const float d = getter(history_[i]) - avg_out;
            var += d * d;
        }
        std_out = sqrtf(var / static_cast<float>(count));
    };

    calc([](const PuttMetrics& m) { return m.face_angle_deg; },  st.avg_face_deg,  st.std_face_deg);
    calc([](const PuttMetrics& m) { return m.tempo_ratio; },     st.avg_tempo,     st.std_tempo);
    calc([](const PuttMetrics& m) { return m.back_length_cm; },  st.avg_back_cm,   st.std_back_cm);
    calc([](const PuttMetrics& m) { return m.follow_length_cm; },st.avg_follow_cm, st.std_follow_cm);
    calc([](const PuttMetrics& m) { return m.strike_toe_mm; },   st.avg_strike_mm, st.std_strike_mm);

    const float score = 100.0f - (st.std_face_deg * 10.0f + st.std_tempo * 15.0f + st.std_back_cm * 1.5f);
    st.consistency_score = static_cast<uint8_t>(clampf(score, 0.0f, 99.0f));
    return st;
}
