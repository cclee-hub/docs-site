import React from 'react';
import Layout from '@theme/Layout';
import {PageMetadata} from '@docusaurus/theme-common';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import '../css/store-order.css';

// Store Order 产品介绍页 /store-order：双语言同路由（en 英文网页店面版 / zh 中文微信小程序版）。
// 中文名「门店订单」（Store Order 直译，2026-12-16 定档）：zh 品牌=E文品牌+中文名
// 「Store Order 门店订单」，用于 nav/title/JSON-LD/OG 图。
// EN 结构与文案按 .loop/20261216-docs-site-store-order-page/copy.md（⑤ Templates 条件节已删：
// 国际版网页店面未应用两套模板——theme green/warm 仅 CN 小程序消费，见 store-order 仓
// server/public/shop/shop.js 头注释）。
// ZH 文案全部以 store-order 仓只读调研为准（2026-12-16）：
// - 架构/定价：docs/decisions/store-saas-decisions.md（商家自有小程序、货款进自有商户号、
//   标准版 ¥1,280 / 专业版 ¥2,980、测试期免费、微信认证费 300/年商家自付、页面注明要求）
// - 开店流程/角色：docs/merchant-guide/index.md（开店链接、店主邀请码、店员邀请小程序码）
// - 界面截图：mp-walk 实机走查产物（store-order 仓 .loop/*/shots/，演示门店数据，只读拷贝）
// - 微信支付：docs/merchant-guide/wxpay-setup.md（JSAPI、1–3 个工作日审核）
// - 通知：server/src/regions/cn/notify.ts（订阅消息：接单通知/订单状态通知/订单取消通知）
// - 已实现边界：server/src/routes/（orders/reports/staff/wxpay-* 等）；券/积分/储值卡/
//   会员/推广员/云打印为定价档位规划未上线，页面以 * 标注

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

/* ===== 共享区块（两语言结构相同，文案不同） ===== */

function TrustStrip({items}: {items: ReadonlyArray<string>}): React.ReactElement {
  return (
    <div className="trust">
      {items.map((t) => (
        <span key={t}>{t}</span>
      ))}
    </div>
  );
}

function StepsSection({
  steps,
  heading,
}: {
  steps: ReadonlyArray<readonly [string, string]>;
  heading: string;
}): React.ReactElement {
  return (
    <section id="how">
      <h2>{heading}</h2>
      <div className="steps">
        {steps.map(([t, d], i) => (
          <div className="step" key={t}>
            <b>
              <i>{i + 1}.</i> {t}
            </b>
            <p>{d}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function FeatsSection({
  feats,
  heading,
}: {
  feats: ReadonlyArray<readonly [string, string]>;
  heading: string;
}): React.ReactElement {
  return (
    <section id="features">
      <h2>{heading}</h2>
      <div className="feats">
        {feats.map(([t, d]) => (
          <div className="feat" key={t}>
            <b>{t}</b>
            <span>{d}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function FaqSection({
  faqs,
  heading,
}: {
  faqs: ReadonlyArray<readonly [string, string]>;
  heading: string;
}): React.ReactElement {
  return (
    <section id="faq">
      <h2>{heading}</h2>
      <div className="faq">
        {faqs.map(([q, a]) => (
          <div className="qa" key={q}>
            <b>{q}</b>
            <p>{a}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ===== 英文版（网页店面，aidevhub.ai） ===== */

const EN_STEPS: ReadonlyArray<readonly [string, string]> = [
  ['Create your store', 'add your products and set pickup or delivery.'],
  ['Share your link', 'on Instagram, Google, or a QR code at the counter.'],
  ['Get orders', 'sound, push and email alerts for every new order.'],
];

const EN_FEATURES: ReadonlyArray<readonly [string, string]> = [
  ['Pickup, delivery & pre-orders', 'let customers order ahead for a time that works.'],
  ['Guest checkout', 'customers just enter their email, no sign-up.'],
  ['Never miss an order', 'instant sound, push and email notifications.'],
  ['Your money, your account', 'payments settle in your own Stripe account.'],
];

const EN_FAQS: ReadonlyArray<readonly [string, string]> = [
  ['Are there any fees?', 'No platform fees or commission. Stripe’s standard processing fees apply.'],
  ['Do my customers need an account?', 'No. They just enter an email to place an order.'],
  ['Where is Store Order available?', 'Wherever Stripe is supported.'],
  [
    'What happens after Beta?',
    'The Free plan stays free. Pro features become a paid plan — $9.99/month or $99/year — with 30 days’ notice.',
  ],
  ['Do you offer support?', 'Store Order is self-serve. Setup takes minutes.'],
];

function EnContent(): React.ReactElement {
  return (
    <>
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
                src="/img/store-order/shop-mobile.webp"
                alt="Store Order storefront on a phone: a bakery menu with breads, cakes and drinks and a add-to-order button"
                width="780"
                height="1688"
              />
            </figure>
          </div>
        </div>
      </header>

      {/* ===== ② Trust strip ===== */}
      <TrustStrip
        items={[
          'No commission — keep every sale',
          'Paid directly to your Stripe',
          'Customers order without an account',
        ]}
      />

      {/* ===== ③ How it works ===== */}
      <StepsSection steps={EN_STEPS} heading="How it works" />

      {/* ===== ④ Features ===== */}
      <FeatsSection feats={EN_FEATURES} heading="Features" />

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
            <p className="plan-price">$9.99 / month · $99 / year</p>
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
      <FaqSection faqs={EN_FAQS} heading="FAQ" />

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
    </>
  );
}

/* ===== 中文版（微信小程序，ccleeai.com） ===== */

const ZH_STEPS: ReadonlyArray<readonly [string, string]> = [
  ['登记门店', '平台发来开店链接，微信打开，照图文步骤填写门店与小程序信息。'],
  ['开通微信支付', '三步指引：查开通状态、商户平台设置、填支付配置表单。'],
  ['领店主身份，开卖', '开店页当场给出店主邀请码，小程序里一键领取；建好商品即可营业。'],
];

const ZH_FEATURES: ReadonlyArray<readonly [string, string]> = [
  ['微信小程序点单', '顾客在微信里扫码即进你的小程序，无需下载 App。'],
  ['自提 · 配送 · 预订', '自提时段、配送费与配送范围，随店设置。'],
  ['新订单即时提醒', '微信订阅消息推送接单与订单状态通知。'],
  ['接单 · 拒单', '店主拒单，订单自动全额退款给顾客。'],
  ['商品与库存管理', '建分类商品、改价格、上下架、标售罄（店员也可以）。'],
  ['店主与店员分工', '店主邀请店员一键进店；营收报表随时看。'],
];

// FAQ 问题来源（2026-12-16 百度联想词，执行日志标注，页面不写来源）：
// #1 [real-search] 微信小程序点单抽点多少
// #2 [real-search] 扫码点单系统多少钱（另证：微信小程序开发一个多少钱）
// #3 [ai-generated] 内容提取（材料清单，来自 wxpay-setup.md）
// #4 [real-search] 微信小程序点单怎么开通
// #5 [ai-generated] 内容提取
// #6 [real-search] 微信小程序点单怎么退款
// #7 [ai-generated] 内容提取（另证：微信小程序店铺怎么开）
const ZH_FAQS: ReadonlyArray<readonly [string, string]> = [
  [
    '微信小程序点单抽点多少？',
    '平台 0 抽成：顾客支付直达你自己的微信支付商户号，平台不经手货款、不参与分账。',
  ],
  [
    '扫码点单系统多少钱？',
    '标准版 ¥1,280/年（1 家门店），专业版 ¥2,980/年（≤5 家门店）；现处测试期，免费开店体验，正式上线后按年付费。',
  ],
  [
    '开店需要准备什么？',
    '个体工商户执照与法人身份证（开通微信支付用，审核约 1–3 个工作日）；微信认证费 300 元/年由商家自付（微信官方收取）。',
  ],
  [
    '微信小程序点单怎么开通？',
    '三步：平台开店链接登记门店信息 → 开通微信支付（审核约 1–3 个工作日）→ 小程序里领店主邀请码，上架商品即可营业。',
  ],
  ['顾客要装什么吗？', '不用，一个 App 都不用装。顾客在微信里扫码打开你的小程序即可点单、微信支付。'],
  [
    '微信小程序点单怎么退款？',
    '付款前顾客可直接取消订单；已付款订单店主拒单后，货款 100% 原路自动退回，无需申请。',
  ],
  [
    '谁来帮我开店？',
    '平台发开店链接与支付配置表单，全程图文指引，开发者直接服务；店主邀请码当场发放，48 小时内有效。',
  ],
];

// 档位功能表（docs/decisions/store-saas-decisions.md「定价（国内）」）；
// 带 * 为规划中未上线，页面注明「陆续上线」
const ZH_PLAN_STANDARD: ReadonlyArray<string> = [
  '微信小程序点单',
  '自提、配送、预订',
  '新订单提醒',
  '云打印小票*',
  '优惠券 · 积分*',
  '邀请有礼*',
  '满减 · 限时折扣*',
];

const ZH_PLAN_PRO: ReadonlyArray<string> = [
  '标准版全部功能',
  '多门店管理与营收报表',
  '储值卡*',
  '会员等级与生日礼*',
  '推广员计划*',
];

// 界面一览：mp-walk 实机截图（store-order 仓 .loop 走查产物，演示数据）。
// 顾客端走查-甜品暖色主题 / 商家端绿色主题均为小程序内置门店主题
const ZH_SHOTS_CUSTOMER: ReadonlyArray<readonly [string, string, string]> = [
  [
    '/img/store-order/mp-menu.webp',
    '小程序点单菜单：门店营业时间、预订提示、商品分类与规格价格',
    '顾客微信里扫码即进你的小程序，菜单直接看',
  ],
  [
    '/img/store-order/mp-detail.webp',
    '商品详情：选规格（大杯/中杯）、加料（珍珠/椰果）、备注留言',
    '选规格、加料、留言，一份一价',
  ],
  [
    '/img/store-order/mp-checkout.webp',
    '确认订单：到店自提或商家配送，选日期时段，提交订单微信支付',
    '自提或配送，选好时段，微信支付',
  ],
];

const ZH_SHOTS_MERCHANT: ReadonlyArray<readonly [string, string, string]> = [
  [
    '/img/store-order/mp-manage-orders.webp',
    '订单管理：全部/待接单/进行中/已完成筛选，接单或拒单退款按钮',
    '新订单提醒进来：接单，或拒单（自动全额退款）',
  ],
  [
    '/img/store-order/mp-manage-products.webp',
    '商品管理：上架/下架、改价、库存与售罄、现做提前天数设置',
    '上下架、改价、标售罄，店员也能管',
  ],
];

function ZhShotsSection(): React.ReactElement {
  return (
    <section id="screens">
      <h2>从点单到接单，都在微信里</h2>
      <p className="sec-sub">以下为小程序实机界面（演示门店数据）。</p>
      <h3 className="shots-group">顾客在微信里</h3>
      <div className="shots shots-3">
        {ZH_SHOTS_CUSTOMER.map(([src, alt, cap]) => (
          <figure className="shot" key={src}>
            <img src={src} alt={alt} width="348" height="752" loading="lazy" />
            <figcaption>{cap}</figcaption>
          </figure>
        ))}
      </div>
      <h3 className="shots-group">你在同一个小程序里管理</h3>
      <div className="shots shots-2">
        {ZH_SHOTS_MERCHANT.map(([src, alt, cap]) => (
          <figure className="shot" key={src}>
            <img src={src} alt={alt} width="348" height="752" loading="lazy" />
            <figcaption>{cap}</figcaption>
          </figure>
        ))}
      </div>
      <p className="shots-note">
        顾客端与管理端是同一个小程序：你按店主角色进管理页，店员只看自己绑定的门店。
      </p>
    </section>
  );
}

function ZhContent(): React.ReactElement {
  const CONTACT = '/about';
  return (
    <>
      {/* ===== Nav ===== */}
      <nav className="nav" aria-label="Store Order 门店订单">
        <span className="nav-brand">
          <BreadIcon />
          Store Order 门店订单
        </span>
        <div className="nav-links">
          <a href="#features">功能</a>
          <a href="#pricing">定价</a>
          <a href="#faq">常见问题</a>
        </div>
        <div className="nav-cta">
          <a className="btn btn-primary btn-sm" href={CONTACT}>
            联系我们开店
          </a>
        </div>
      </nav>

      {/* ===== ① Hero ===== */}
      <header className="lp-hero">
        <div className="hero-grid">
          <div>
            <h1>你自己的微信小程序点单</h1>
            <p className="sub">
              顾客在微信里下单：自提、配送、预订。货款直达你自己的微信支付商户号，平台零抽成。
            </p>
            <div className="cta-row">
              <a className="btn btn-primary" href={CONTACT}>
                联系我们开店
              </a>
              <a className="btn btn-ghost" href="#pricing">
                查看定价
              </a>
            </div>
          </div>
          <div className="hero-shot">
            <figure className="phone" style={{margin: 0}}>
              <img
                src="/img/store-order/mp-menu.webp"
                alt="Store Order 微信小程序点单菜单：门店营业时间、预订提示、商品分类与规格价格，底部有购物车栏"
                width="348"
                height="752"
              />
            </figure>
          </div>
        </div>
      </header>

      {/* ===== ② Trust strip ===== */}
      <TrustStrip
        items={['货款直达自有商户号', '平台零抽成', '微信里即点即用，无需下载', '拒单自动全额退款']}
      />

      {/* ===== ③ How it works ===== */}
      <StepsSection steps={ZH_STEPS} heading="怎么开店" />

      {/* ===== ④ Features ===== */}
      <FeatsSection feats={ZH_FEATURES} heading="核心功能" />

      {/* ===== ⑤ 界面一览（mp-walk 实机截图） ===== */}
      <ZhShotsSection />

      {/* ===== ⑥ Pricing ===== */}
      <section id="pricing">
        <h2>定价</h2>
        <div className="plans">
          <div className="plan">
            <div className="plan-head">
              <span className="plan-name">标准版</span>
              <span className="plan-badge">测试期免费</span>
            </div>
            <p className="plan-price">¥1,280 / 年 · 1 家门店</p>
            <ul>
              {ZH_PLAN_STANDARD.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <a className="btn btn-ghost" href={CONTACT}>
              联系我们开店
            </a>
          </div>
          <div className="plan plan-pro">
            <div className="plan-head">
              <span className="plan-name">专业版</span>
              <span className="plan-badge">测试期免费</span>
            </div>
            <p className="plan-price">¥2,980 / 年 · ≤5 家门店（超出单独报价）</p>
            <ul>
              {ZH_PLAN_PRO.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            <a className="btn btn-primary" href={CONTACT}>
              联系我们开店
            </a>
          </div>
        </div>
        <p className="beta-note">带 * 功能陆续上线中，以开通时确认为准。现处测试期：免费开店体验，正式上线后按年付费。</p>
        <p className="beta-note">
          微信认证费 300 元/年由商家自付（微信官方收取）；货款进商家自有商户号，平台零抽成；价格按年度公布，可能调整。
        </p>
      </section>

      {/* ===== ⑦ FAQ ===== */}
      <FaqSection faqs={ZH_FAQS} heading="常见问题" />

      {/* ===== ⑧ Bottom CTA ===== */}
      <section className="final">
        <h2>开一家自己的点单小程序。</h2>
        <div className="cta-row" style={{justifyContent: 'center'}}>
          <a className="btn btn-primary" href={CONTACT}>
            联系我们开店
          </a>
        </div>
      </section>

      {/* ===== Footer ===== */}
      <footer className="lp-footer">
        <a href={CONTACT}>联系我们</a>
        <a href="/terms">服务条款</a>
        <a href="/privacy">隐私政策</a>
        <span className="copy">© ccleeai.com</span>
      </footer>
    </>
  );
}

/* ===== 页面外壳：按站点语言分流（en=英文网页店面版 / zh=中文小程序版） ===== */

export default function StoreOrderPage(): React.ReactElement {
  const {
    i18n: {currentLocale},
  } = useDocusaurusContext();
  const isZh = currentLocale === 'zh';

  const title = isZh
    ? 'Store Order 门店订单 — 微信小程序点单 · 自提 · 配送 · 预订'
    : 'Store Order — Your own online ordering page. Zero commission.';
  const description = isZh
    ? 'Store Order 门店订单，商家自有微信小程序点单：自提、配送、预订，货款直达你的微信支付商户号，平台零抽成。标准版 ¥1,280/年起，测试期免费，拒单自动全额退款。'
    : 'Take pickup, delivery and pre-orders from your own link. Payments go straight to your Stripe account.';
  const ogImage = isZh ? '/img/store-order/og-zh.png' : '/img/store-order/og.png';

  const appJsonLd = isZh
    ? {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'Store Order 门店订单',
        applicationCategory: 'BusinessApplication',
        operatingSystem: '微信小程序',
        url: 'https://ccleeai.com/store-order/',
        description,
        image: 'https://ccleeai.com/img/store-order/og-zh.png',
        offers: {'@type': 'Offer', price: '1280', priceCurrency: 'CNY'},
      }
    : {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'Store Order',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Web',
        url: 'https://aidevhub.ai/store-order/',
        description,
        image: 'https://aidevhub.ai/img/store-order/og.png',
        offers: {'@type': 'Offer', price: '9.99', priceCurrency: 'USD'},
      };

  const faqJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: ZH_FAQS.map(([q, a]) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: {'@type': 'Answer', text: a},
    })),
  };

  return (
    <Layout title={title} description={description}>
      {/* OG 图（Layout 不透传 image，用 PageMetadata 补；canonical 由站点 i18n url 自动生成） */}
      <PageMetadata image={ogImage}>
        <script type="application/ld+json">
          {JSON.stringify(isZh ? [appJsonLd, faqJsonLd] : appJsonLd)}
        </script>
      </PageMetadata>

      <main className="solp">
        <div className="wrap">{isZh ? <ZhContent /> : <EnContent />}</div>
      </main>
    </Layout>
  );
}
