#include <Arduino.h>
#include <lvgl.h>
#include "board_pins.h"
#include "hw_drivers.h"
#include "putt_config.h"
#include "putt_engine.h"
#include "ui_lvgl.h"

// =============================================================================
// Instàncies globals (RAM estàtica per evitar desbordament de pila a FreeRTOS)
// =============================================================================
static HwDrivers         g_hw;
static PutterConfig      g_config;
static PuttEngine        g_engine(g_config);
static PuttUiLvgl        g_ui;
static SemaphoreHandle_t g_data_mutex = nullptr;

// Dades compartides entre Core 1 (IMU/DSP) i Core 0 (UI LVGL)
static SetupStatus  g_shared_setup{};
static PuttMetrics  g_shared_last_putt{};
static SessionStats g_shared_stats{};
static PuttMetrics  g_shared_recent[10]{};
static uint16_t     g_shared_recent_count = 0;
static bool         g_new_putt_flag       = false;
static bool         g_config_dirty_flag   = false;

// Buffer parcial LVGL (466 x 40 línies = ~37 KB en RAM interna)
static lv_disp_draw_buf_t g_lv_draw_buf;
static lv_color_t         g_lv_buf1[LCD_WIDTH * 40];

// Callback de volcat de pantalla LVGL -> CO5300 (QSPI)
static void displayFlushCb(lv_disp_drv_t* disp, const lv_area_t* area, lv_color_t* color_p) {
    const uint16_t w = static_cast<uint16_t>(area->x2 - area->x1 + 1);
    const uint16_t h = static_cast<uint16_t>(area->y2 - area->y1 + 1);
    g_hw.flushDisplay(area->x1, area->y1, w, h, reinterpret_cast<uint16_t*>(color_p));
    lv_disp_flush_ready(disp);
}

// Callback tàctil LVGL -> CST9217 (I2C)
static void touchReadCb(lv_indev_drv_t* drv, lv_indev_data_t* data) {
    (void)drv;
    int16_t x = 0, y = 0;
    if (g_hw.readTouch(x, y)) {
        data->state   = LV_INDEV_STATE_PRESSED;
        data->point.x = x;
        data->point.y = y;
    } else {
        data->state = LV_INDEV_STATE_RELEASED;
    }
}

// Callback quan l'usuari modifica unitats / Stimp / longitud / mà des de la pantalla tàctil
static void onUiConfigChanged(const PutterConfig& new_cfg) {
    if (xSemaphoreTake(g_data_mutex, pdMS_TO_TICKS(10)) == pdTRUE) {
        g_config = new_cfg;
        g_config_dirty_flag = true;
        xSemaphoreGive(g_data_mutex);
    }
}

// =============================================================================
// Tasca Core 1: Lectura d'alta freqüència QMI8658 (500 Hz) + Motor DSP
// =============================================================================
static void imuTask(void* pvParameters) {
    (void)pvParameters;
    const TickType_t period = pdMS_TO_TICKS(1000 / IMU_SAMPLE_RATE_HZ);
    TickType_t lastWake = xTaskGetTickCount();

    for (;;) {
        // Sincronitza canvis de configuració fets des de la UI
        if (g_config_dirty_flag && xSemaphoreTake(g_data_mutex, 0) == pdTRUE) {
            g_engine.setConfig(g_config);
            g_config_dirty_flag = false;
            xSemaphoreGive(g_data_mutex);
        }

        ImuSample sample{};
        if (g_hw.readImu(sample)) {
            const bool completed = g_engine.update(sample);

            if (xSemaphoreTake(g_data_mutex, 0) == pdTRUE) {
                g_shared_setup = g_engine.getSetupStatus();
                if (completed) {
                    g_shared_last_putt = g_engine.getLastPutt();
                    g_shared_stats     = g_engine.getSessionStats(10);

                    const uint16_t hist_n = g_engine.getHistoryCount();
                    const uint16_t copy_n = hist_n < 10 ? hist_n : 10;
                    const uint16_t start  = hist_n - copy_n;
                    for (uint16_t i = 0; i < copy_n; ++i) {
                        g_shared_recent[i] = g_engine.getHistoryItem(start + i);
                    }
                    g_shared_recent_count = copy_n;
                    g_new_putt_flag = true;
                }
                xSemaphoreGive(g_data_mutex);
            }
        }

        vTaskDelayUntil(&lastWake, period);
    }
}

// =============================================================================
// Tasca Core 0: Interfície gràfica LVGL 466x466 + tàctil + bateria
// =============================================================================
static void uiTask(void* pvParameters) {
    (void)pvParameters;

    lv_init();
    lv_disp_draw_buf_init(&g_lv_draw_buf, g_lv_buf1, nullptr, LCD_WIDTH * 40);

    static lv_disp_drv_t disp_drv;
    lv_disp_drv_init(&disp_drv);
    disp_drv.hor_res  = LCD_WIDTH;
    disp_drv.ver_res  = LCD_HEIGHT;
    disp_drv.flush_cb = displayFlushCb;
    disp_drv.draw_buf = &g_lv_draw_buf;
    lv_disp_drv_register(&disp_drv);

    static lv_indev_drv_t indev_drv;
    lv_indev_drv_init(&indev_drv);
    indev_drv.type    = LV_INDEV_TYPE_POINTER;
    indev_drv.read_cb = touchReadCb;
    lv_indev_drv_register(&indev_drv);

    g_ui.init(g_config, onUiConfigChanged);
    g_ui.updateBattery(g_hw.readBatteryPercent());

    uint32_t last_setup_ui_ms = 0;
    uint32_t last_batt_ms     = 0;

    for (;;) {
        SetupStatus  setup_snap{};
        PuttMetrics  latest_snap{};
        SessionStats stats_snap{};
        PuttMetrics  recent_snap[10]{};
        uint16_t     recent_cnt   = 0;
        bool         has_new_putt = false;

        if (xSemaphoreTake(g_data_mutex, pdMS_TO_TICKS(2)) == pdTRUE) {
            setup_snap = g_shared_setup;
            if (g_new_putt_flag) {
                latest_snap = g_shared_last_putt;
                stats_snap  = g_shared_stats;
                recent_cnt  = g_shared_recent_count;
                for (uint16_t i = 0; i < recent_cnt; ++i) {
                    recent_snap[i] = g_shared_recent[i];
                }
                g_new_putt_flag = false;
                has_new_putt    = true;
            }
            xSemaphoreGive(g_data_mutex);
        }

        const uint32_t now = millis();
        if (now - last_setup_ui_ms >= 60) {
            g_ui.updateSetup(setup_snap);
            last_setup_ui_ms = now;
        }
        if (now - last_batt_ms >= 10000) {
            g_ui.updateBattery(g_hw.readBatteryPercent());
            last_batt_ms = now;
        }

        if (has_new_putt) {
            g_ui.updatePutt(latest_snap, stats_snap, recent_snap, recent_cnt);
            Serial.printf("[PUTT #%lu] Cara: %+.1f° | Ritme: %.1f:1 | Enrere: %.1f cm | Endavant: %.1f cm | Rodament: %.1f m | Impacte: %+.0f mm\n",
                          static_cast<unsigned long>(latest_snap.putt_id),
                          latest_snap.face_angle_deg,
                          latest_snap.tempo_ratio,
                          latest_snap.back_length_cm,
                          latest_snap.follow_length_cm,
                          latest_snap.est_roll_m,
                          latest_snap.strike_toe_mm);
        }

        lv_timer_handler();
        vTaskDelay(pdMS_TO_TICKS(16)); // ~60 FPS
    }
}

void setup() {
    Serial.begin(115200);
    delay(300);

    Serial.println("=========================================");
    Serial.println("  Putt Analyzer — ESP32-S3 AMOLED 1.75C  ");
    Serial.println("=========================================");

    // Inicialització dels 4 xips de maquinari (AXP2101, CO5300, CST9217, QMI8658)
    g_hw.initAll();
    g_hw.setBrightnessPct(g_config.brightness_pct);

    Serial.printf("Unitats: %s | Putter: %.1f cm | Stimp: %.1f\n",
                  g_config.units == UnitSystem::METRIC ? "Metric" : "Imperial",
                  g_config.shaft_length_cm,
                  g_config.green_stimp);

    g_data_mutex = xSemaphoreCreateMutex();

    // Arrencada de l'arquitectura Dual-Core (Core 1 = IMU/DSP, Core 0 = UI LVGL)
    xTaskCreatePinnedToCore(imuTask, "imu_task", 12288, nullptr, 3, nullptr, 1);
    xTaskCreatePinnedToCore(uiTask,  "ui_task",  16384, nullptr, 2, nullptr, 0);
}

void loop() {
    vTaskDelay(pdMS_TO_TICKS(1000));
}
