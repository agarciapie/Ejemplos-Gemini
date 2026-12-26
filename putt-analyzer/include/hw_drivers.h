#pragma once

#include <stdint.h>
#include <lvgl.h>
#include "putt_types.h"

// =============================================================================
// Capa d'abstracció de maquinari: Waveshare ESP32-S3-Touch-AMOLED-1.75C
//   - Pantalla AMOLED 466x466: CO5300 (QSPI)
//   - Tàctil capacitiu:        CST9217 (I2C)
//   - IMU 6 eixos (500 Hz):    QMI8658 (I2C)
//   - Gestió d'energia:        AXP2101 (I2C)
// =============================================================================

struct HwStatus {
    bool display_ok = false;
    bool touch_ok   = false;
    bool imu_ok     = false;
    bool pmu_ok     = false;
};

class HwDrivers {
public:
    bool initAll();
    const HwStatus& getStatus() const { return status_; }

    // --- Pantalla CO5300 ---
    void flushDisplay(int16_t x, int16_t y, uint16_t w, uint16_t h, uint16_t* pixels_be);
    void setBrightnessPct(uint8_t pct);
    void setDisplaySleep(bool sleep);

    // --- Tàctil CST9217 (protegit amb mutex I2C) ---
    bool readTouch(int16_t& x, int16_t& y);

    // --- IMU QMI8658 (protegit amb mutex I2C) ---
    bool readImu(ImuSample& out_sample);

    // --- PMIC AXP2101 (protegit amb mutex I2C) ---
    uint8_t readBatteryPercent();
    bool    isCharging();

private:
    HwStatus status_{};
    bool initDisplay();
    bool initPmu();
    bool initTouch();
    bool initImu();
};
