#ifndef LV_CONF_H
#define LV_CONF_H

#include <stdint.h>

// =============================================================================
// Configuració LVGL 8.4 per a Waveshare ESP32-S3-Touch-AMOLED-1.75C (466x466)
// =============================================================================

#define LV_COLOR_DEPTH          16
#define LV_COLOR_16_SWAP        1       // Big-endian RGB565 per QSPI CO5300
#define LV_COLOR_SCREEN_TRANSP  0

// Memòria dinàmica (usa malloc/free d'ESP32-S3 amb suport PSRAM)
#define LV_MEM_CUSTOM           1
#define LV_MEM_CUSTOM_INCLUDE   <stdlib.h>
#define LV_MEM_CUSTOM_ALLOC     malloc
#define LV_MEM_CUSTOM_FREE      free
#define LV_MEM_CUSTOM_REALLOC   realloc

// Refresc a ~60 FPS
#define LV_DISP_DEF_REFR_PERIOD 16
#define LV_INDEV_DEF_READ_PERIOD 20

// Tick automàtic amb millis() d'Arduino
#define LV_TICK_CUSTOM          1
#define LV_TICK_CUSTOM_INCLUDE  "Arduino.h"
#define LV_TICK_CUSTOM_SYS_TIME_EXPR (millis())

// DPI aproximat pantalla 1.75" 466x466 (~376 DPI)
#define LV_DPI_DEF              260

// Fonts incloses (català / números grans)
#define LV_FONT_MONTSERRAT_12   1
#define LV_FONT_MONTSERRAT_14   1
#define LV_FONT_MONTSERRAT_16   1
#define LV_FONT_MONTSERRAT_20   1
#define LV_FONT_MONTSERRAT_24   1
#define LV_FONT_MONTSERRAT_32   1
#define LV_FONT_MONTSERRAT_48   1
#define LV_FONT_DEFAULT         &lv_font_montserrat_16

// Widgets utilitzats per les 9 pantalles del Putt Analyzer
#define LV_USE_ARC              1
#define LV_USE_BAR              1
#define LV_USE_BTN              1
#define LV_USE_CANVAS           1
#define LV_USE_IMG              1
#define LV_USE_LABEL            1
#define LV_USE_LINE             1
#define LV_USE_SLIDER           1
#define LV_USE_TILEVIEW         1

// Tema fosc AMOLED
#define LV_USE_THEME_DEFAULT    1
#define LV_THEME_DEFAULT_DARK   1

// Logs desactivats en release per rendiment
#define LV_USE_LOG              0
#define LV_USE_PERF_MONITOR     0

#endif // LV_CONF_H
