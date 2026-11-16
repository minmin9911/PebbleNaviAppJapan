#pragma once
#include <stddef.h>
#include <string.h>

// Copy at most size - 1 bytes without splitting a UTF-8 character.
static inline void utf8_copy(char* dest, size_t size, const char* src)
{
    if (size == 0) return;
    size_t len = strlen(src);
    if (len >= size)
    {
        len = size - 1;
        while (len > 0 && ((unsigned char)src[len] & 0xC0) == 0x80) len--;
    }
    memcpy(dest, src, len);
    dest[len] = '\0';
}
