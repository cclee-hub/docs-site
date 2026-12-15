const fs = require('fs');
const path = require('path');

// 英文站专属页面：中文站构建（SITE=zh）不生成这些页面——postBuild 直接从构建产物删除页面目录。
// sitemap 剔除不在此处（sitemap 插件 postBuild 晚于自定义插件执行，改写会被覆盖），
// 由 docusaurus.config.ts 的 createSitemapItems 在源头过滤（两处共用同一份页面表见配置内注释）。
// 英文站构建（SITE=ai / 未设）为 no-op。
const EN_ONLY_PAGES = ['/store-order/'];

module.exports = function pluginEnOnlyPages() {
  return {
    name: 'plugin-en-only-pages',
    async postBuild({ outDir }) {
      if (process.env.SITE !== 'zh') return;
      const out = outDir.replace(/\/+$/, '');

      const removed = [];
      for (const page of EN_ONLY_PAGES) {
        const dir = path.join(out, page);
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
          removed.push(page);
        }
      }
      if (removed.length) {
        console.log(`[plugin-en-only-pages] zh 构建剔除英文专属页 ${removed.join(', ')}`);
      }
    },
  };
};
