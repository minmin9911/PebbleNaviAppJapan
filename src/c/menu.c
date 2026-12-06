#include <pebble.h>
#include "menu.h"
#include "dictation.h"
#include "utf8.h"

#define MAX_DEST_NAMES 30
#define MAX_NAME_LEN 64
#define ITEM_HEIGHT 36

static MenuMode s_mode = MODE_MAP;
static Layer* s_menu_layer;
static MenuSendCallback s_send_cb;
static bool s_has_route;
static bool s_backlight_on;
static char s_backlight_label[32];
static RouteMode s_route_mode;
static char s_route_label[32];
static int s_rotation_mode;
static char s_rotation_label[32];

static int s_selected_index;
static int s_about_page;

static char s_dest_names[MAX_DEST_NAMES][MAX_NAME_LEN];
static int s_dest_names_total;
static int s_dest_names_received;
static bool s_collecting_dests;
static bool s_loading_history;
static int s_dest_scroll_offset;
static bool s_show_dictation;
static bool s_preview_ready;
static bool s_preview_failed;
static uint32_t s_preview_token;

static void update_backlight_label(void)
{
    snprintf(s_backlight_label, sizeof(s_backlight_label),
             s_backlight_on ? "照明: オン" : "照明: オフ");
}

static void update_route_label(void)
{
    static const char* names[] = {
        [ROUTE_MODE_WALKING] = "徒歩",
        [ROUTE_MODE_CYCLING] = "自転車",
        [ROUTE_MODE_DRIVING] = "車",
    };
    snprintf(s_route_label, sizeof(s_route_label),
             "移動: %s", names[s_route_mode]);
}

static void update_rotation_label(void)
{
    snprintf(s_rotation_label, sizeof(s_rotation_label),
             "地図: %s", s_rotation_mode == 2 ? "進行方向" : s_rotation_mode == 1 ? "案内方向" : "北固定");
}

static void draw_about(GContext* ctx, GRect bounds)
{
    graphics_context_set_fill_color(ctx, GColorBlack);
    graphics_fill_rect(ctx, bounds, 0, GCornerNone);
    graphics_context_set_text_color(ctx, GColorWhite);

    static const char* const pages[][7] = {
        {
            "NaviAppJapanは",
            "JonnyKrengの",
            "Navi Appを元にした",
            "日本語フォークです",
            "開発者に感謝します",
            "",
            "v 1 / 2",
        },
        {
            "地図データ:",
            "(c) OpenStreetMap",
            "contributors (ODbL)",
            "",
            "著作権表示は",
            "スマホの設定へ",
            "▲ 2 / 2",
        },
    };
    const char* const* lines = pages[s_about_page];
    int num_lines = 7;
    int line_h = 18;
    int total_h = num_lines * line_h;
    int y = bounds.origin.y + (bounds.size.h - total_h) / 2;

    for (int i = 0; i < num_lines; i++)
    {
        GRect r = GRect(0, y, bounds.size.w, line_h);
        const char* font_key = (s_about_page == 1 && (i == 1 || i == 2))
                               ? FONT_KEY_GOTHIC_14 : FONT_KEY_GOTHIC_18;
        graphics_draw_text(ctx, lines[i],
                           fonts_get_system_font(font_key),
                           r, GTextOverflowModeTrailingEllipsis,
                           GTextAlignmentCenter, NULL);
        y += line_h;
    }
}

static void menu_layer_update_proc(Layer* layer, GContext* ctx)
{
    GRect bounds = layer_get_bounds(layer);

    if (s_mode == MODE_DICTATE_PREVIEW)
    {
        graphics_context_set_fill_color(ctx, GColorBlack);
        graphics_fill_rect(ctx, GRect(0, 0, bounds.size.w, 22), 0, GCornerNone);
        graphics_context_set_text_color(ctx, GColorWhite);
        graphics_draw_text(ctx, dictation_get_name(s_selected_index),
                           fonts_get_system_font(FONT_KEY_GOTHIC_14_BOLD),
                           GRect(0, 0, bounds.size.w, 22), GTextOverflowModeTrailingEllipsis,
                           GTextAlignmentCenter, NULL);
        graphics_context_set_fill_color(ctx, GColorBulgarianRose);
        graphics_fill_rect(ctx, GRect(bounds.size.w - 30, 27, 30, 25), 4, GCornersLeft);
        graphics_draw_text(ctx, "+", fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD),
                           GRect(bounds.size.w - 30, 25, 30, 25), GTextOverflowModeTrailingEllipsis,
                           GTextAlignmentCenter, NULL);
        graphics_fill_rect(ctx, GRect(bounds.size.w - 36, bounds.size.h / 2 - 12, 36, 25), 4, GCornersLeft);
        graphics_draw_text(ctx, "GO", fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD),
                           GRect(bounds.size.w - 36, bounds.size.h / 2 - 14, 36, 25),
                           GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
        if (!s_preview_ready) {
            graphics_context_set_fill_color(ctx, GColorBlack);
            graphics_fill_rect(ctx, GRect(0, bounds.size.h - 24, bounds.size.w, 24), 0, GCornerNone);
            graphics_draw_text(ctx, s_preview_failed ? "取得失敗 戻る" : "地図を読込中", fonts_get_system_font(FONT_KEY_GOTHIC_14_BOLD),
                               GRect(0, bounds.size.h - 24, bounds.size.w, 24),
                               GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
        }
        return;
    }

    graphics_context_set_fill_color(ctx, GColorBlack);
    graphics_fill_rect(ctx, bounds, 0, GCornerNone);

    if (s_mode == MODE_ABOUT)
    {
        draw_about(ctx, bounds);
        return;
    }

    if (s_mode == MODE_DICTATE_WAITING)
    {
        graphics_context_set_text_color(ctx, GColorWhite);
        GRect r = GRect(0, (bounds.size.h - 24) / 2, bounds.size.w, 24);
        graphics_draw_text(ctx, dictation_get_status_text(),
                           fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                           r, GTextOverflowModeTrailingEllipsis,
                           GTextAlignmentCenter, NULL);
        return;
    }

    if (s_mode == MODE_MAIN_MENU)
    {
#if defined(PBL_ROUND)
        int center_y = bounds.size.h / 2 - ITEM_HEIGHT / 2;
#else
        int num_visible = s_has_route ? 7 : 6;
        int item_h = ITEM_HEIGHT;
        if (num_visible * item_h > bounds.size.h)
        {
            item_h = bounds.size.h / num_visible;
        }
        int start_y = (bounds.size.h - num_visible * item_h) / 2;
#endif

        int drawn = 0;
        for (int slot = 0; slot < 7; slot++)
        {
            if (slot == 1 && !s_has_route) continue;

            const char* text;
            switch (slot)
            {
                case 0: text = "目的地を選択"; break;
                case 1: text = "案内を終了";       break;
                case 2: text = "現在地を保存";      break;
                case 3: text = s_route_label;        break;
                case 4: text = s_backlight_label;    break;
                case 5: text = s_rotation_label;     break;
                default: text = "アプリ情報";             break;
            }

#if defined(PBL_ROUND)
            int item_y = center_y + (drawn - s_selected_index) * ITEM_HEIGHT;
            if (item_y + ITEM_HEIGHT <= 0 || item_y >= bounds.size.h)
            { drawn++; continue; }
#else
            int item_y = start_y + drawn * item_h;
#endif

#if defined(PBL_ROUND)
            GRect item_rect = GRect(0, item_y, bounds.size.w, ITEM_HEIGHT);
#else
            GRect item_rect = GRect(0, item_y, bounds.size.w, item_h);
#endif

            if (drawn == s_selected_index)
            {
                graphics_context_set_fill_color(ctx, GColorWhite);
                graphics_fill_rect(ctx, item_rect, 0, GCornerNone);
                graphics_context_set_text_color(ctx, GColorBlack);
            }
            else
            {
                graphics_context_set_text_color(ctx, GColorWhite);
            }

            graphics_draw_text(ctx, text,
                               fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                               item_rect, GTextOverflowModeTrailingEllipsis,
                               GTextAlignmentCenter, NULL);
            drawn++;
        }
    }
    else if (s_mode == MODE_DEST_LIST || s_mode == MODE_HISTORY_LIST)
    {
        bool history = s_mode == MODE_HISTORY_LIST;
        bool show_dictate = !history && s_show_dictation;
        int dict_offset = show_dictate ? 1 : 0;
        int total_items = history ? s_dest_names_total : s_dest_names_total + dict_offset + 1;
        if (history && total_items == 0) {
            graphics_context_set_text_color(ctx, GColorWhite);
            graphics_draw_text(ctx, "履歴はありません", fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                               GRect(0, bounds.size.h / 2 - 18, bounds.size.w, ITEM_HEIGHT),
                               GTextOverflowModeTrailingEllipsis, GTextAlignmentCenter, NULL);
        }
#if defined(PBL_ROUND)
        int center_y = bounds.size.h / 2 - ITEM_HEIGHT / 2;
#else
        int max_visible = bounds.size.h / ITEM_HEIGHT;
        if (s_selected_index < s_dest_scroll_offset)
        {
            s_dest_scroll_offset = s_selected_index;
        }
        else if (s_selected_index >= s_dest_scroll_offset + max_visible)
        {
            s_dest_scroll_offset = s_selected_index - max_visible + 1;
        }
#endif

        for (int slot = 0; slot < total_items; slot++)
        {
#if defined(PBL_ROUND)
            int item_y = center_y + (slot - s_selected_index) * ITEM_HEIGHT;
            if (item_y + ITEM_HEIGHT <= 0 || item_y >= bounds.size.h) continue;
#else
            int drawn = slot - s_dest_scroll_offset;
            if (drawn < 0 || drawn >= max_visible) continue;
            int item_y = drawn * ITEM_HEIGHT;
#endif

            GRect item_rect = GRect(0, item_y, bounds.size.w, ITEM_HEIGHT);

            if (slot == s_selected_index)
            {
                graphics_context_set_fill_color(ctx, GColorWhite);
                graphics_fill_rect(ctx, item_rect, 0, GCornerNone);
                graphics_context_set_text_color(ctx, GColorBlack);
            }
            else
            {
                graphics_context_set_text_color(ctx, GColorWhite);
            }

            if (show_dictate && slot == 0)
            {
                graphics_draw_text(ctx, "> 音声入力",
                                   fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                                   item_rect, GTextOverflowModeTrailingEllipsis,
                                   GTextAlignmentCenter, NULL);
            }
            else if (!history && slot == dict_offset)
            {
                graphics_draw_text(ctx, "過去の目的地履歴",
                                   fonts_get_system_font(FONT_KEY_GOTHIC_18_BOLD),
                                   item_rect, GTextOverflowModeTrailingEllipsis,
                                   GTextAlignmentCenter, NULL);
            }
            else
            {
                graphics_draw_text(ctx, s_dest_names[history ? slot : slot - dict_offset - 1],
                                   fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                                   item_rect, GTextOverflowModeTrailingEllipsis,
                                   GTextAlignmentCenter, NULL);
            }
        }
    }
    else if (s_mode == MODE_DICTATE_LIST)
    {
        int total = dictation_get_total();
#if defined(PBL_ROUND)
        int center_y = bounds.size.h / 2 - ITEM_HEIGHT / 2;
#else
        int max_visible = bounds.size.h / ITEM_HEIGHT;
        if (s_selected_index < s_dest_scroll_offset)
            s_dest_scroll_offset = s_selected_index;
        else if (s_selected_index >= s_dest_scroll_offset + max_visible)
            s_dest_scroll_offset = s_selected_index - max_visible + 1;
#endif

        for (int i = 0; i <= total; i++)
        {
#if defined(PBL_ROUND)
            int item_y = center_y + (i - s_selected_index) * ITEM_HEIGHT;
            if (item_y + ITEM_HEIGHT <= 0 || item_y >= bounds.size.h) continue;
#else
            int drawn = i - s_dest_scroll_offset;
            if (drawn < 0 || drawn >= max_visible) continue;
            int item_y = drawn * ITEM_HEIGHT;
#endif

            GRect item_rect = GRect(0, item_y, bounds.size.w, ITEM_HEIGHT);

            if (i == s_selected_index)
            {
                graphics_context_set_fill_color(ctx, GColorWhite);
                graphics_fill_rect(ctx, item_rect, 0, GCornerNone);
                graphics_context_set_text_color(ctx, GColorBlack);
            }
            else
            {
                graphics_context_set_text_color(ctx, GColorWhite);
            }

            char line[100];
            if (i == total) snprintf(line, sizeof(line), "Photonで再検索");
            else snprintf(line, sizeof(line), "%s (%s)",
                          dictation_get_name(i), dictation_get_dist(i));

            graphics_draw_text(ctx, line,
                               fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                               item_rect, GTextOverflowModeTrailingEllipsis,
                               GTextAlignmentCenter, NULL);
        }
    }
}

static void dictation_event_cb(DictationEvent event, const char* status_text)
{
    switch (event)
    {
        case DictationEventListening:
            s_mode = MODE_DICTATE_WAITING;
            break;
        case DictationEventSearching:
            s_mode = MODE_DICTATE_WAITING;
            break;
        case DictationEventResultsReady:
            s_mode = MODE_DICTATE_LIST;
            s_selected_index = 0;
            s_dest_scroll_offset = 0;
            break;
        case DictationEventFailed:
        case DictationEventCancelled:
            s_mode = MODE_DEST_LIST;
            s_selected_index = 0;
            break;
    }
    layer_mark_dirty(s_menu_layer);
}

void menu_init(Layer* parent_layer, MenuSendCallback send_cb)
{
    s_send_cb = send_cb;
    s_mode = MODE_MAP;
    s_selected_index = 0;
    s_has_route = false;
    s_backlight_on = false;
    update_backlight_label();
    s_route_mode = ROUTE_MODE_WALKING;
    update_route_label();
    s_rotation_mode = false;
    update_rotation_label();
    s_collecting_dests = false;
    s_loading_history = false;
    s_dest_names_total = 0;
    s_dest_names_received = 0;
    s_dest_scroll_offset = 0;
    s_show_dictation = true;

    dictation_init(dictation_event_cb);

    s_menu_layer = layer_create(layer_get_bounds(parent_layer));
    layer_set_update_proc(s_menu_layer, menu_layer_update_proc);
    layer_set_hidden(s_menu_layer, true);
    layer_add_child(parent_layer, s_menu_layer);
}

void menu_destroy(void)
{
    light_enable(false);
    dictation_destroy();
    if (s_menu_layer)
    {
        layer_destroy(s_menu_layer);
        s_menu_layer = NULL;
    }
}

MenuMode menu_get_mode(void)
{
    return s_mode;
}

void menu_show_main(void)
{
    s_mode = MODE_MAIN_MENU;
    s_selected_index = 0;
    s_collecting_dests = false;
    layer_set_hidden(s_menu_layer, false);
    layer_mark_dirty(s_menu_layer);
}

void menu_set_has_route(bool has_route)
{
    s_has_route = has_route;
    if (s_mode == MODE_MAIN_MENU)
    {
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_set_route_mode(RouteMode mode)
{
    s_route_mode = mode;
    update_route_label();
    if (s_mode == MODE_MAIN_MENU)
    {
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_set_rotation_mode(int mode)
{
    s_rotation_mode = (mode >= 0 && mode <= 2) ? mode : 0;
    update_rotation_label();
    if (s_mode == MODE_MAIN_MENU)
    {
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_set_show_dictation(bool show)
{
    s_show_dictation = show;
}

void menu_preview_ready(int32_t result)
{
    uint32_t token = result < 0 ? (uint32_t)(-result) : (uint32_t)result;
    if (s_mode == MODE_DICTATE_PREVIEW && token == s_preview_token) {
        s_preview_failed = result < 0;
        s_preview_ready = result > 0;
        layer_mark_dirty(s_menu_layer);
    }
}

void menu_hide(void)
{
    s_mode = MODE_MAP;
    s_selected_index = 0;
    s_collecting_dests = false;
    dictation_destroy();
    layer_set_hidden(s_menu_layer, true);
}

static void reset_dest_collection(void)
{
    s_collecting_dests = true;
    s_dest_names_total = 0;
    s_dest_names_received = 0;
    s_dest_scroll_offset = 0;
    for (int i = 0; i < MAX_DEST_NAMES; i++)
    {
        s_dest_names[i][0] = '\0';
    }
}

bool menu_handle_up(void)
{
    if (s_mode == MODE_MAP || s_mode == MODE_DICTATE_PREVIEW) return false;

    if (s_mode == MODE_ABOUT)
    {
        if (s_about_page > 0)
        {
            s_about_page--;
            layer_mark_dirty(s_menu_layer);
        }
        return true;
    }

    if (s_selected_index > 0)
    {
        s_selected_index--;
        layer_mark_dirty(s_menu_layer);
    }
    return true;
}

bool menu_handle_down(void)
{
    if (s_mode == MODE_MAP || s_mode == MODE_DICTATE_PREVIEW) return false;

    if (s_mode == MODE_ABOUT)
    {
        if (s_about_page < 1)
        {
            s_about_page++;
            layer_mark_dirty(s_menu_layer);
        }
        return true;
    }

    int max_index;
    if (s_mode == MODE_MAIN_MENU)
    {
        max_index = s_has_route ? 6 : 5;
    }
    else if (s_mode == MODE_DEST_LIST)
    {
        max_index = s_dest_names_total + (s_show_dictation ? 1 : 0);
    }
    else if (s_mode == MODE_DICTATE_LIST)
    {
        max_index = dictation_get_total();
    }
    else
    {
        max_index = s_dest_names_total - 1;
    }

    if (s_selected_index < max_index)
    {
        s_selected_index++;
        layer_mark_dirty(s_menu_layer);
    }
    return true;
}

bool menu_handle_select(void)
{
    if (s_mode == MODE_MAP) return false;
    if (s_mode == MODE_DICTATE_PREVIEW)
    {
        if (!s_preview_ready) return true;
        if (s_send_cb) s_send_cb(MESSAGE_KEY_DICTATE_PREVIEW_ACTION, (s_preview_token << 1) | 1);
        menu_hide();
        return true;
    }

    if (s_mode == MODE_MAIN_MENU)
    {
        static const int slot_noroute[6] = {0, 2, 3, 4, 5, 6};
        int slot = s_has_route ? s_selected_index : slot_noroute[s_selected_index];

            switch (slot)
            {
                case 0:
                    s_loading_history = false;
                    reset_dest_collection();
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_REQUEST_DESTINATIONS, 1);
                    break;
                case 1:
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_STOP_ROUTING, 1);
                    s_has_route = false;
                    menu_hide();
                    break;
                case 2:
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_SAVE_CURRENT_LOCATION, 1);
                    menu_hide();
                    break;
                case 3:
                    s_route_mode = (s_route_mode + 1) % 3;
                    update_route_label();
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_ROUTE_MODE, s_route_mode);
                    layer_mark_dirty(s_menu_layer);
                    break;
                case 4:
                    s_backlight_on = !s_backlight_on;
                    light_enable(s_backlight_on);
                    update_backlight_label();
                    layer_mark_dirty(s_menu_layer);
                    break;
                case 5:
                    s_rotation_mode = (s_rotation_mode + 1) % 3;
                    update_rotation_label();
                    if (s_send_cb) s_send_cb(MESSAGE_KEY_ROTATION_MODE, s_rotation_mode);
                    layer_mark_dirty(s_menu_layer);
                    break;
                default:
                    s_mode = MODE_ABOUT;
                    s_about_page = 0;
                    s_selected_index = 0;
                    layer_mark_dirty(s_menu_layer);
                    break;
            }
    }
    else if (s_mode == MODE_ABOUT)
    {
        s_mode = MODE_MAIN_MENU;
        s_selected_index = s_has_route ? 6 : 5;
        layer_mark_dirty(s_menu_layer);
    }
    else if (s_mode == MODE_DEST_LIST)
    {
        if (s_show_dictation && s_selected_index == 0)
        {
            if (!dictation_start())
            {
                layer_mark_dirty(s_menu_layer);
            }
        }
        else if (s_selected_index == (s_show_dictation ? 1 : 0))
        {
            s_loading_history = true;
            reset_dest_collection();
            if (s_send_cb) s_send_cb(MESSAGE_KEY_REQUEST_DESTINATIONS, 2);
        }
        else
        {
            int dest_idx = s_selected_index - (s_show_dictation ? 1 : 0) - 1;
            if (s_send_cb) s_send_cb(MESSAGE_KEY_SELECTED_DEST_INDEX, dest_idx);
            menu_hide();
        }
    }
    else if (s_mode == MODE_HISTORY_LIST)
    {
        if (s_selected_index < s_dest_names_total) {
            if (s_send_cb) s_send_cb(MESSAGE_KEY_HISTORY_SELECT_INDEX, s_selected_index);
            menu_hide();
        }
    }
    else if (s_mode == MODE_DICTATE_LIST)
    {
        if (s_selected_index == dictation_get_total())
        {
            s_mode = MODE_DICTATE_WAITING;
            if (s_send_cb) s_send_cb(MESSAGE_KEY_DICTATE_SELECT_INDEX, 255);
            layer_mark_dirty(s_menu_layer);
        }
        else
        {
            s_preview_token = (s_preview_token % 0x7ffffe) + 1;
            s_preview_ready = false;
            s_preview_failed = false;
            if (s_send_cb) s_send_cb(MESSAGE_KEY_DICTATE_SELECT_INDEX, (s_preview_token << 8) | s_selected_index);
            s_mode = MODE_DICTATE_PREVIEW;
            layer_mark_dirty(s_menu_layer);
        }
    }

    return true;
}

bool menu_handle_back(void)
{
    if (s_mode == MODE_MAP) return false;
    if (s_mode == MODE_DICTATE_PREVIEW)
    {
        if (s_send_cb) s_send_cb(MESSAGE_KEY_DICTATE_PREVIEW_ACTION, s_preview_token << 1);
        s_mode = MODE_DICTATE_LIST;
        layer_mark_dirty(s_menu_layer);
        return true;
    }

    if (s_mode == MODE_DEST_LIST || s_mode == MODE_ABOUT)
    {
        s_mode = MODE_MAIN_MENU;
        s_selected_index = 0;
        s_collecting_dests = false;
        layer_mark_dirty(s_menu_layer);
    }
    else if (s_mode == MODE_HISTORY_LIST)
    {
        s_loading_history = false;
        reset_dest_collection();
        if (s_send_cb) s_send_cb(MESSAGE_KEY_REQUEST_DESTINATIONS, 1);
    }
    else if (s_mode == MODE_DICTATE_LIST || s_mode == MODE_DICTATE_WAITING)
    {
        dictation_cancel();
        s_mode = MODE_DEST_LIST;
        s_selected_index = 0;
        layer_mark_dirty(s_menu_layer);
    }
    else
    {
        menu_hide();
    }

    return true;
}

bool menu_handle_message(DictionaryIterator* iter)
{
    Tuple* preview_result = dict_find(iter, MESSAGE_KEY_DICTATE_PREVIEW_READY);
    if (preview_result) {
        menu_preview_ready(preview_result->value->int32);
        return true;
    }
    Tuple* total_t = dict_find(iter, MESSAGE_KEY_DEST_NAMES_TOTAL);
    if (total_t)
    {
        if (!s_collecting_dests) return true;
        reset_dest_collection();
        s_dest_names_total = total_t->value->uint8;
        if (s_dest_names_total > MAX_DEST_NAMES) s_dest_names_total = MAX_DEST_NAMES;
        if (s_dest_names_total == 0)
        {
            s_collecting_dests = false;
            s_mode = s_loading_history ? MODE_HISTORY_LIST : MODE_DEST_LIST;
            s_selected_index = 0;
            s_dest_scroll_offset = 0;
            layer_mark_dirty(s_menu_layer);
        }
        return true;
    }

    if (s_collecting_dests)
    {
        Tuple* idx_t = dict_find(iter, MESSAGE_KEY_SELECTED_DEST_INDEX);
        Tuple* name_t = dict_find(iter, MESSAGE_KEY_DEST_NAME);
        if (idx_t && name_t)
        {
            int idx = idx_t->value->uint8;
            if (idx < MAX_DEST_NAMES)
            {
                utf8_copy(s_dest_names[idx], sizeof(s_dest_names[idx]), name_t->value->cstring);
                s_dest_names_received++;

                if (s_dest_names_total > 0 && s_dest_names_received >= s_dest_names_total)
                {
                    s_collecting_dests = false;
                    s_mode = s_loading_history ? MODE_HISTORY_LIST : MODE_DEST_LIST;
                    s_selected_index = 0;
                    s_dest_scroll_offset = 0;
                    layer_mark_dirty(s_menu_layer);
                }
            }
            return true;
        }
    }

    if (dictation_handle_message(iter)) return true;

    return false;
}
