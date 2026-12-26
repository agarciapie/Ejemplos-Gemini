#include "hw_drivers.h"
#include "board_pins.h"

#include <Arduino.h>
#include <Wire.h>
#include <Arduino_GFX_Library.h>
#include <SensorQMI8658.hpp>
#include "touch/TouchDrvCST92xx.h"

#define XPOWERS_CHIP_AXP2101
#include <XPowersLib.h>

namespace {

// Bus QSPI i controlador AMOLED CO5300
Arduino_DataBus* g_bus = nullptr;
Arduino_CO5300*  g_gfx = nullptr;

// Perifèrics compartits al bus I2C (GPIO 15 SDA / GPIO 14 SCL)
TouchDrvCST92xx  g_touch;
SensorQMI8658    g_imu;
XPowersPMU       g_pmu;

// Mutex per evitar col·lisions al bus I2C entre Core 1 (IMU 500 Hz) i Core 0 (Touch/PMU)
SemaphoreHandle_t g_i2c_mutex = nullptr;

inline bool lockI2c(uint32_t timeout_ms = 5) {
    if (!g_i2c_mutex) return true;
    return xSemaphoreTake(g_i2c_mutex, pdMS_TO_TICKS(timeout_ms)) == pdTRUE;
}

inline void unlockI2c() {
    if (g_i2c_mutex) xSemaphoreGive(g_i2c_mutex);
}

} // namespace

bool HwDrivers::initAll() {
    g_i2c_mutex = xSemaphoreCreateMutex();

    // Inicialitzem el bus I2C compartit a 400 kHz
    Wire.begin(I2C_SDA_PIN, I2C_SCL_PIN, I2C_FREQ_HZ);

    status_.pmu_ok     = initPmu();
    status_.display_ok = initDisplay();
    status_.touch_ok   = initTouch();
    status_.imu_ok     = initImu();

    Serial.printf("[HW] PMU:%s | AMOLED:%s | TOUCH:%s | IMU:%s\n",
                  status_.pmu_ok     ? "OK" : "ERR",
                  status_.display_ok ? "OK" : "ERR",
                  status_.touch_ok   ? "OK" : "ERR",
                  status_.imu_ok     ? "OK" : "ERR");

    return status_.display_ok;
}

bool HwDrivers::initPmu() {
    if (!lockI2c(50)) return false;
    bool ok = g_pmu.begin(Wire, AXP2101_SLAVE_ADDRESS, I2C_SDA_PIN, I2C_SCL_PIN);
    if (ok) {
        g_pmu.enableBattDetection();
        g_pmu.enableVbusVoltageMeasure();
        g_pmu.enableBattVoltageMeasure();
        g_pmu.enableSystemVoltageMeasure();
        g_pmu.setChargeTargetVoltage(XPOWERS_AXP2101_CHG_VOL_4V2);
    }
    unlockI2c();
    return ok;
}

bool HwDrivers::initDisplay() {
    // QSPI: CS=12, PCLK=38, D0=4, D1=5, D2=6, D3=7
    g_bus = new Arduino_ESP32QSPI(
        LCD_CS_PIN, LCD_PCLK_PIN,
        LCD_DATA0_PIN, LCD_DATA1_PIN, LCD_DATA2_PIN, LCD_DATA3_PIN
    );

    // CO5300 466x466 (offset horitzontal habitual de 6 px al panell circular 1.75")
    g_gfx = new Arduino_CO5300(
        g_bus, LCD_RST_PIN, 0 /* rotation */,
        LCD_WIDTH, LCD_HEIGHT,
        6, 0, 6, 0
    );

    if (!g_gfx->begin()) {
        return false;
    }

    g_gfx->fillScreen(0x0000);
    g_gfx->setBrightness(220); // ~85% brillantor inicial
    return true;
}

bool HwDrivers::initTouch() {
    if (!lockI2c(50)) return false;
    g_touch.setPins(TOUCH_RST_PIN, TOUCH_INT_PIN);
    bool ok = g_touch.begin(Wire, I2C_ADDR_CST9217, I2C_SDA_PIN, I2C_SCL_PIN);
    if (!ok) {
        // Algunes revisions del CST9217 responen a 0x5A o 0x15
        ok = g_touch.begin(Wire, 0x15, I2C_SDA_PIN, I2C_SCL_PIN);
    }
    if (ok) {
        g_touch.setMaxCoordinates(LCD_WIDTH, LCD_HEIGHT);
    }
    unlockI2c();
    return ok;
}

bool HwDrivers::initImu() {
    if (!lockI2c(50)) return false;
    bool ok = g_imu.begin(Wire, I2C_ADDR_QMI8658, I2C_SDA_PIN, I2C_SCL_PIN);
    if (!ok) {
        // Adreça alternativa QMI8658 (0x6A)
        ok = g_imu.begin(Wire, 0x6A, I2C_SDA_PIN, I2C_SCL_PIN);
    }

    if (ok) {
        // 8G per captar pics secs d'impacte sense saturar; 512 dps per a torsió ràpida
        g_imu.configAccelerometer(
            SensorQMI8658::ACC_RANGE_8G,
            SensorQMI8658::ACC_ODR_500Hz,
            SensorQMI8658::LPF_MODE_0
        );
        g_imu.configGyroscope(
            SensorQMI8658::GYR_RANGE_512DPS,
            SensorQMI8658::GYR_ODR_448_4Hz,
            SensorQMI8658::LPF_MODE_0
        );
        g_imu.enableGyroscope();
        g_imu.enableAccelerometer();
    }
    unlockI2c();
    return ok;
}

void HwDrivers::flushDisplay(int16_t x, int16_t y, uint16_t w, uint16_t h, uint16_t* pixels_be) {
    if (!status_.display_ok || !g_gfx) return;
    g_gfx->draw16bitBeRGBBitmap(x, y, pixels_be, w, h);
}

void HwDrivers::setBrightnessPct(uint8_t pct) {
    if (!status_.display_ok || !g_gfx) return;
    if (pct > 100) pct = 100;
    const uint8_t val = static_cast<uint8_t>((static_cast<uint16_t>(pct) * 255) / 100);
    g_gfx->setBrightness(val);
}

void HwDrivers::setDisplaySleep(bool sleep) {
    if (!status_.display_ok || !g_gfx) return;
    if (sleep) g_gfx->displayOff();
    else       g_gfx->displayOn();
}

bool HwDrivers::readTouch(int16_t& x, int16_t& y) {
    if (!status_.touch_ok) return false;
    if (!lockI2c(2)) return false;
    int16_t tx = 0, ty = 0;
    const uint8_t touched = g_touch.getPoint(&tx, &ty, 1);
    unlockI2c();
    if (touched > 0) {
        x = tx;
        y = ty;
        return true;
    }
    return false;
}

bool HwDrivers::readImu(ImuSample& out_sample) {
    if (!status_.imu_ok) return false;
    if (!lockI2c(2)) return false;

    bool ready = g_imu.getDataReady();
    if (ready) {
        out_sample.timestamp_ms = millis();
        g_imu.getAccelerometer(out_sample.ax_g, out_sample.ay_g, out_sample.az_g);
        g_imu.getGyroscope(out_sample.gx_dps, out_sample.gy_dps, out_sample.gz_dps);
    }
    unlockI2c();
    return ready;
}

uint8_t HwDrivers::readBatteryPercent() {
    if (!status_.pmu_ok) return 100;
    if (!lockI2c(5)) return 100;
    int pct = g_pmu.isBatteryConnect() ? g_pmu.getBatteryPercent() : 100;
    unlockI2c();
    if (pct < 0) pct = 0;
    if (pct > 100) pct = 100;
    return static_cast<uint8_t>(pct);
}

bool HwDrivers::isCharging() {
    if (!status_.pmu_ok) return false;
    if (!lockI2c(5)) return false;
    bool chg = g_pmu.isCharging();
    unlockI2c();
    return chg;
}
