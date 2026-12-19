<script setup>
import { computed, onMounted } from 'vue'
import { useHead } from '@unhead/vue'
import { useGlobalState } from '../store'
import { useIsMobile } from '../utils/composables'
import { APP_CONFIG } from '../config'
import Header from './Header.vue'
import Footer from './Footer.vue'

const { useSideMargin } = useGlobalState()
const adClient = APP_CONFIG.GOOGLE_AD_CLIENT;
const adSlot = APP_CONFIG.GOOGLE_AD_SLOT;
const isMobile = useIsMobile()
const showSideMargin = computed(() => !isMobile.value && useSideMargin.value);
const showAd = computed(() => !isMobile.value && adClient && adSlot);
const gridMaxCols = computed(() => showAd.value ? 8 : 12);

if (showAd.value) {
  useHead({
    script: [{
      src: `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${adClient}`,
      async: true,
      crossorigin: 'anonymous',
    }],
  })
}

onMounted(() => {
  // check if google ad is enabled
  if (showAd.value) {
    (window.adsbygoogle = window.adsbygoogle || []).push({});
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  }
})
</script>

<template>
  <n-grid x-gap="12" :cols="gridMaxCols">
    <n-gi v-if="showSideMargin" span="1">
      <div class="side" v-if="showAd">
        <ins class="adsbygoogle" style="display:block" :data-ad-client="adClient" :data-ad-slot="adSlot"
          data-ad-format="auto" data-full-width-responsive="true"></ins>
      </div>
    </n-gi>
    <n-gi :span="!showSideMargin ? gridMaxCols : (gridMaxCols - 2)">
      <div class="main">
        <n-space vertical>
          <n-layout style="min-height: 80vh;">
            <Header />
            <router-view></router-view>
          </n-layout>
          <Footer />
        </n-space>
      </div>
    </n-gi>
    <n-gi v-if="showSideMargin" span="1">
      <div class="side" v-if="showAd">
        <ins class="adsbygoogle" style="display:block" :data-ad-client="adClient" :data-ad-slot="adSlot"
          data-ad-format="auto" data-full-width-responsive="true"></ins>
      </div>
    </n-gi>
  </n-grid>
  <n-back-top />
</template>

<style scoped>
.side {
  height: 100vh;
}

.main {
  height: 100vh;
  text-align: center;
}

.n-grid {
  height: 100%;
}

.n-gi {
  height: 100%;
}

.n-space {
  height: 100%;
}
</style>
