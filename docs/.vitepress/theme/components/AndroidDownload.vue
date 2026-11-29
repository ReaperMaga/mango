<script setup lang="ts">
import { computed } from 'vue'
import { useData } from 'vitepress'
import type { ThemeConfig } from '../../config'

/** The phone app's current Android APK: one download button, its checksum and release page. */
const { theme } = useData<ThemeConfig>()
const android = computed(() => theme.value.release.android)
</script>

<template>
  <div class="apk">
    <a class="apk__btn" :href="android.apkUrl" :download="android.file">
      <svg class="apk__icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19.5h14" />
      </svg>
      Download for Android
    </a>
    <span class="apk__meta">
      <code>{{ android.file }}</code> ·
      <a :href="android.shaUrl">SHA-256</a> ·
      <a :href="android.url">release {{ android.tag }}</a>
    </span>
  </div>
</template>

<style scoped>
.apk {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin: 16px 0;
}
.apk__btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 18px;
  border-radius: 8px;
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text);
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
  transition: background 0.15s ease-out, transform 0.1s ease-out;
}
.apk__btn:hover { background: var(--vp-button-brand-hover-bg); color: var(--vp-button-brand-text); }
.apk__btn:active { transform: translateY(1px); }
.apk__icon {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.9;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.apk__meta { font-size: 13px; color: var(--vp-c-text-2); }
</style>
