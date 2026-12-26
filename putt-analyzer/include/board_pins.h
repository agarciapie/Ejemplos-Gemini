#pragma once

// =============================================================================
// Mapa de pins: Waveshare ESP32-S3-Touch-AMOLED-1.75C
// =============================================================================

// --- Pantalla AMOLED 1.75" 466x466 (Driver CO5300 via QSPI) ---
#define LCD_WIDTH           466
#define LCD_HEIGHT          466
#define LCD_CS_PIN          12
#define LCD_PCLK_PIN        38
#define LCD_DATA0_PIN       4
#define LCD_DATA1_PIN       5
#define LCD_DATA2_PIN       6
#define LCD_DATA3_PIN       7
#define LCD_RST_PIN         1

// --- Bus I2C compartit (Tàctil CST9217, IMU QMI8658, PMIC AXP2101, RTC PCF85063) ---
#define I2C_SDA_PIN         15
#define I2C_SCL_PIN         14
#define I2C_FREQ_HZ         400000

// --- Controlador tàctil (CST9217) ---
#define TOUCH_INT_PIN       11
#define TOUCH_RST_PIN       40

// --- Adreces I2C habituals dels perifèrics integrats ---
#define I2C_ADDR_QMI8658    0x6B  // IMU 6 eixos (alternativa 0x6A segons revisió)
#define I2C_ADDR_AXP2101    0x34  // PMIC gestió de bateria
#define I2C_ADDR_PCF85063   0x51  // Rellotge RTC
#define I2C_ADDR_CST9217    0x5A  // Tàctil capacitiu

// --- Àudio (ES8311 + ES7210) — opcional per a metrònom de tempo ---
#define AUDIO_I2S_MCLK_PIN  42
#define AUDIO_I2S_SCLK_PIN  9
#define AUDIO_I2S_LCLK_PIN  45
#define AUDIO_I2S_DOUT_PIN  8
#define AUDIO_I2S_DSIN_PIN  10
#define AUDIO_PA_CTRL_PIN   46

// --- Botons integrats ---
#define BTN_BOOT_PIN        0
