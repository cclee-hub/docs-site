import React from 'react';
import Layout from '@theme/Layout';
import {PageMetadata} from '@docusaurus/theme-common';
import '../css/store-order.css';

// Store Order 产品介绍页（英文站专属单页 /store-order，中文站构建不生成：
// plugins/plugin-en-only-pages.js 在 SITE=zh 构建后剔除产物与 sitemap 条目）。
// 结构与文案严格按 .loop/20261216-docs-site-store-order-page/copy.md（⑤ Templates 条件节
// 已删：国际版网页店面未应用两套模板——theme green/warm 仅 CN 小程序消费，
// 国际版店面视觉固定暖焙手绘令牌，见 store-order 仓 server/public/shop/shop.js 头注释）。

const APP = 'https://store-order.aidevhub.ai';
const SIGNUP = `${APP}/signup`;
// 登录页现网路由 = GET /login（store-order 仓 auth-email.ts；copy.md 的 /login.html
// 无对应路由，现网落到需令牌的 API 回 401，实测 2026-12-16，故以 /login 为准）
const LOGIN = `${APP}/login`;

// 面包图标（产品店面同源 icon.svg 的面包图形，容器改为站点 ProductListRow 同款
// 紫渐变圆角芯片 + 白色线条；渐变 id 带 solp 前缀防与站点内联 SVG 撞 id）
function BreadIcon(): React.ReactElement {
  return (
    <svg viewBox="0 0 64 64" role="img" aria-label="Store Order logo">
      <defs>
        <linearGradient id="solpBrandGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9333EA" />
          <stop offset="1" stopColor="#7E22CE" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="14" fill="url(#solpBrandGrad)" />
      <path
        d="M17 34c0-8 5-13 15-13s15 5 15 13v3c0 2-2 3-4 3H21c-2 0-4-1-4-3z"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <line x1="24" y1="26" x2="22" y2="31" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
      <line x1="33" y1="25" x2="31" y2="30" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
      <line x1="41" y1="26" x2="39" y2="31" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

const STEPS: ReadonlyArray<readonly [string, string]> = [
  ['Create your store', 'add your products and set pickup or delivery.'],
  ['Share your link', 'on Instagram, Google, or a QR code at the counter.'],
  ['Get orders', 'sound, push and email alerts for every new order.'],
];

const FEATURES: ReadonlyArray<readonly [string, string]> = [
  ['Pickup, delivery & pre-orders', 'let customers order ahead for a time that works.'],
  ['Guest checkout', 'customers just enter their email, no sign-up.'],
  ['Never miss an order', 'instant sound, push and email notifications.'],
  ['Your money, your account', 'payments settle in your own Stripe account.'],
];

const FAQS: ReadonlyArray<readonly [string, string]> = [
  ['Are there any fees?', 'No platform fees or commission. Stripe’s standard processing fees apply.'],
  ['Do my customers need an account?', 'No. They just enter an email to place an order.'],
  ['Where is Store Order available?', 'Wherever Stripe is supported.'],
  [
    'What happens after Beta?',
    'The Free plan stays free. Pro features become a paid plan, with 30 days’ notice.',
  ],
  ['Do you offer support?', 'Store Order is self-serve. Setup takes minutes.'],
];

export default function StoreOrderPage(): React.ReactElement {
  const title = 'Store Order — Your own online ordering page. Zero commission.';
  const description =
    'Take pickup, delivery and pre-orders from your own link. Payments go straight to your Stripe account.';

  const appJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Store Order',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    url: 'https://aidevhub.ai/store-order/',
    description,
    image: 'https://aidevhub.ai/img/store-order/og.png',
    offers: {'@type': 'Offer', price: '0', priceCurrency: 'USD'},
  };

  return (
    <Layout title={title} description={description}>
      {/* OG 图（Layout 不透传 image，用 PageMetadata 补；canonical 由站点 i18n url 自动生成） */}
      <PageMetadata image="/img/store-order/og.png">
        <script type="application/ld+json">{JSON.stringify(appJsonLd)}</script>
      </PageMetadata>

      <main className="solp">
        <div className="wrap">
          {/* ===== Nav ===== */}
          <nav className="nav" aria-label="Store Order">
            <span className="nav-brand">
              <BreadIcon />
              Store Order
            </span>
            <div className="nav-links">
              <a href="#features">Features</a>
              <a href="#pricing">Pricing</a>
              <a href="#faq">FAQ</a>
            </div>
            <div className="nav-cta">
              <a className="btn btn-ghost btn-sm" href={LOGIN}>
                Log in
              </a>
              <a className="btn btn-primary btn-sm" href={SIGNUP}>
                Start free
              </a>
            </div>
          </nav>

          {/* ===== ① Hero ===== */}
          {/* lp-hero/lp-footer：避撞 Infima 全局 .hero/.footer 组件类
              （深色模式下其背景被 --ifm-hero/footer-*-color 接管成炭黑） */}
          <header className="lp-hero">
            <div className="hero-grid">
              <div>
                <h1>Your own online ordering page. Zero commission.</h1>
                <p className="sub">
                  Take pickup, delivery and pre-orders from your own link. Payments go straight
                  to your Stripe account.
                </p>
                <div className="cta-row">
                  <a className="btn btn-primary" href={SIGNUP}>
                    Start free
                  </a>
                  <a className="btn btn-ghost" href={LOGIN}>
                    Merchant log in
                  </a>
                </div>
              </div>
              <div className="hero-shot">
                <figure className="phone" style={{margin: 0}}>
                  <img
                    src="/img/store-order/shop-mobile.png"
                    alt="Store Order storefront on a phone: a bakery menu with breads, cakes and drinks and a add-to-order button"
                    width="780"
                    height="1688"
                  />
                </figure>
              </div>
            </div>
          </header>

          {/* ===== ② Trust strip ===== */}
          <div className="trust">
            <span>No commission — keep every sale</span>
            <span>Paid directly to your Stripe</span>
            <span>Customers order without an account</span>
          </div>

          {/* ===== ③ How it works ===== */}
          <section id="how">
            <h2>How it works</h2>
            <div className="steps">
              {STEPS.map(([t, d], i) => (
                <div className="step" key={t}>
                  <b>
                    <i>{i + 1}.</i> {t}
                  </b>
                  <p>{d}</p>
                </div>
              ))}
            </div>
          </section>

          {/* ===== ④ Features ===== */}
          <section id="features">
            <h2>Features</h2>
            <div className="feats">
              {FEATURES.map(([t, d]) => (
                <div className="feat" key={t}>
                  <b>{t}</b>
                  <span>{d}</span>
                </div>
              ))}
            </div>
          </section>

          {/* ===== ⑥ Pricing ===== */}
          <section id="pricing">
            <h2>Pricing</h2>
            <div className="plans">
              <div className="plan">
                <div className="plan-head">
                  <span className="plan-name">Free</span>
                  <span className="plan-price">$0 forever</span>
                </div>
                <ul>
                  <li>Full online store</li>
                  <li>Own Stripe payments</li>
                  <li>Pickup, delivery &amp; pre-orders</li>
                  <li>Sound, push &amp; email order alerts</li>
                  <li>Self-serve</li>
                </ul>
                <a className="btn btn-ghost" href={SIGNUP}>
                  Start free
                </a>
              </div>
              <div className="plan plan-pro">
                <div className="plan-head">
                  <span className="plan-name">Pro</span>
                  <span className="plan-badge">Free during Beta</span>
                </div>
                <ul>
                  <li>Everything in Free</li>
                  <li>Remove “Powered by”</li>
                  <li>Custom domain</li>
                  <li>Multiple locations</li>
                </ul>
                <a className="btn btn-primary" href={SIGNUP}>
                  Join the Beta
                </a>
              </div>
            </div>
            <p className="beta-note">
              Beta: the first 20 stores get all Pro features free through Dec 31, 2027. We’ll
              notify you 30 days before Beta ends.
            </p>
          </section>

          {/* ===== ⑦ FAQ ===== */}
          <section id="faq">
            <h2>FAQ</h2>
            <div className="faq">
              {FAQS.map(([q, a]) => (
                <div className="qa" key={q}>
                  <b>{q}</b>
                  <p>{a}</p>
                </div>
              ))}
            </div>
          </section>

          {/* ===== ⑧ Bottom CTA ===== */}
          <section className="final">
            <h2>Open your store today.</h2>
            <div className="cta-row" style={{justifyContent: 'center'}}>
              <a className="btn btn-primary" href={SIGNUP}>
                Start free
              </a>
            </div>
          </section>

          {/* ===== Footer ===== */}
          <footer className="lp-footer">
            <a href={`${APP}/terms`}>Terms</a>
            <a href={`${APP}/privacy`}>Privacy</a>
            <a href={`${APP}/refund`}>Refund</a>
            <a href={LOGIN}>Merchant log in</a>
            <span className="copy">© aidevhub.ai</span>
          </footer>
        </div>
      </main>
    </Layout>
  );
}
