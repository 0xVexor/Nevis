<div align="center" dir="rtl">

<img src="spike/tiptap/src-tauri/icons/128x128.png" alt="Nevis" width="96" height="96">

# Nevis.

**فضای کار یادداشت‌برداری محلی با پشتیبانی از فارسی و راست‌به‌چپ.**

ویرایشگر بلوکی · پیوند صفحه‌ها و گراف · فلش‌کارت با تکرار فاصله‌دار · همگام‌سازی اختیاری

[![Build installers](https://img.shields.io/github/actions/workflow/status/0xVexor/Nevis/release.yml?label=build)](https://github.com/0xVexor/Nevis/actions/workflows/release.yml)
[![Latest release](https://img.shields.io/github/v/release/0xVexor/Nevis?include_prereleases&label=release)](https://github.com/0xVexor/Nevis/releases)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-6c72ff)

[دانلود](https://github.com/0xVexor/Nevis/releases) · [وب‌سایت](https://0xvexor.github.io/Nevis/) · [حریم خصوصی](https://0xvexor.github.io/Nevis/privacy.html) · [English](README.md)

<br>

<img src="docs/screenshots/editor.png" alt="ویرایشگر نویس با یک یادداشت دوزبانهٔ فارسی و انگلیسی، برچسب‌ها و پیوند صفحه‌ها" width="100%">

</div>

<div dir="rtl">

---

## چرا Nevis

فارسی و انگلیسی را در یک صفحه بنویسید. جهت متن را **برای هر بلوک جداگانه** تعیین کنید، از پاراگراف و فهرست گرفته تا جدول و Callout. با پیوندها و بک‌لینک‌ها بین یادداشت‌های مرتبط جابه‌جا شوید.

نویس یادداشت‌ها را در پوشهٔ فضای کاری روی کامپیوترتان ذخیره می‌کند. می‌توانید بدون حساب و آفلاین کار کنید. اگر می‌خواهید یک فضای کاری را بین چند دستگاه همگام کنید، وارد حساب شوید.

## قابلیت‌ها

### ادیتور

- **جهت متن برای هر بلوک:** `/rtl`، `/ltr`، `/auto`، `Ctrl+Shift+←/→` و میانبر Word (هر دو Shift/Ctrl سمت چپ یا راست).
- **بلوک‌های غنی:** عنوان، لیست، چک‌لیست، نقل‌قول، جدول RTL، Callout، Toggle قابل‌جمع‌شدن و تصویر.
- **فرمول ریاضی** با KaTeX (`$x$` و `$$`).
- **نمودار** با [Mermaid](https://mermaid.js.org/): متن بنویسید و نمودار زنده بگیرید؛ بزرگ‌نمایی، جابه‌جایی و تبدیل به کد. چسباندن متن Mermaid خودکار تشخیص داده می‌شود.
- **بلوک کد:** ۲۴ زبان با رنگ‌آمیزی، تشخیص خودکار و تورفتگی با `Tab` و `Enter`.
- **Markdown:** شورت‌کات‌های زنده هنگام تایپ و چسباندن Markdown خام.
- **منوی دستور** با `/` و `Ctrl+/` (با کیبورد فارسی هم کار می‌کند)؛ روی متن انتخاب‌شده، همان انتخاب را تبدیل می‌کند.
- **لینک صفحه** با `[[`، `@` یا `/لینک` و **بک‌لینک** خودکار در هر صفحه.
- **جست‌وجو در صفحه** (`Ctrl+F`) که هم‌ارزی «ي/ی» و «ك/ک» و نیم‌فاصله را می‌فهمد.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/editor-blocks.png" alt="بلوک کد جاوااسکریپت، فرمول KaTeX و نمودار Mermaid"></td>
<td width="50%"><img src="docs/screenshots/reader.png" alt="حالت مطالعه"></td>
</tr>
<tr>
<td align="center"><sub>کد، فرمول KaTeX و نمودار Mermaid</sub></td>
<td align="center"><sub>حالت مطالعه: بدون حواس‌پرتی، با اندازه و عرض قابل‌تنظیم</sub></td>
</tr>
</table>

### فضای کار

- **صفحه، زیرصفحه و پوشه** با کشیدن و رها کردن، علاقه‌مندی، آیکون و کاور (گرادیان یا تصویر).
- **برچسب و وضعیت** (انجام‌نشده / در حال انجام / انجام‌شده) برای هر صفحه و **جدول صفحه‌ها** با فیلتر و مرتب‌سازی.
- **گراف** ارتباط صفحه‌ها، برای کل Vault یا اطراف صفحه‌ی جاری.
- **جست‌وجوی سریع و پالت دستور** با `Ctrl+K`.
- **قالب‌ها:** جلسه‌ی درس، خلاصه‌ی فصل، تمرین، صورت‌جلسه، فهرست کارها.
- **حالت مطالعه** (`Ctrl+.`): نمایش فقط‌خواندنی شبیه برگه، با فهرست عنوان‌ها و درصد پیشرفت.
- **چاپ / PDF** با استایل چاپ تمیز.
- **ظاهر:** تم روشن، تاریک یا سیستم، رنگ تأکید، پس‌زمینه، فونت ادیتور و رابط فارسی / انگلیسی.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/graph.png" alt="گراف"></td>
<td width="50%"><img src="docs/screenshots/table.png" alt="جدول صفحه‌ها"></td>
</tr>
<tr>
<td align="center"><sub>گراف</sub></td>
<td align="center"><sub>جدول صفحه‌ها</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/search.png" alt="جست‌وجوی سریع با نتیجه‌های برجسته‌شده"></td>
<td width="50%"><img src="docs/screenshots/templates.png" alt="گالری قالب‌ها با پیش‌نمایش صورت‌جلسه"></td>
</tr>
<tr>
<td align="center"><sub>جست‌وجوی سریع</sub></td>
<td align="center"><sub>قالب‌ها</sub></td>
</tr>
</table>

### مطالعه و یادگیری

- **فلش‌کارت از یادداشت‌ها:** هر بلوک Toggle یک کارت است (عنوان سؤال، محتوا جواب).
- **تکرار فاصله‌دار** (به سبک SM-2) با نمره‌های *دوباره / سخت / خوب / آسان*، برای یک صفحه یا کل Vault.

<img src="docs/screenshots/flashcards.png" alt="مرور فلش‌کارت" width="70%">

### داده‌ی شما

- **فایل‌های محلی فضای کاری.** نویس صفحه‌ها را با قالب JSON ذخیره می‌کند و نام فایل پیوست‌ها را از هش محتوای آن‌ها می‌سازد.
- **تاریخچه‌ی نسخه‌ها:** تا ۴۰ نسخه برای هر صفحه، با پیش‌نمایش و بازگردانی.
- **سطل زبالهٔ صفحه‌ها** صفحه‌های حذف‌شده را هفت روز نگه می‌دارد.
- **وارد کردن** فایل‌های Markdown و **Vault ابسیدین** (پوشه‌ها، `[[لینک|alias]]`، `![[تصویر]]`، تگ‌ها، front matter و callout).
- **خروجی** zip (ساختار پوشه‌ای، `assets/` و front matter) یا پشتیبان JSON.

### همگام‌سازی بین دستگاه‌ها

- **همگام‌سازی اختیاری** با سرور پیش‌فرض نویس یا [سروری که خودتان راه می‌اندازید](server/README.md).
- **ویرایش‌های هم‌زمان** روی بلوک‌های جداگانه می‌توانند خودکار ادغام شوند. تعارض‌ها را می‌توانید در همان صفحه ببینید و حل کنید.

### شخصی‌سازی

<table>
<tr>
<td width="50%"><img src="docs/screenshots/dark.png" alt="تم تاریک"></td>
<td width="50%"><img src="docs/screenshots/settings.png" alt="تنظیمات ظاهر"></td>
</tr>
<tr>
<td align="center"><sub>تم تاریک</sub></td>
<td align="center"><sub>تم، رنگ تأکید و سبک نوار کناری</sub></td>
</tr>
</table>

<img src="docs/screenshots/home.png" alt="صفحهٔ خانهٔ نویس با یادداشت‌های اخیر، علاقه‌مندی‌ها و دسترسی سریع" width="100%">

## دانلود

آخرین نصب‌کننده را از صفحه‌ی **[Releases](https://github.com/0xVexor/Nevis/releases)** بگیرید:

| سیستم‌عامل | فایل |
|---|---|
| ویندوز ۱۰ / ۱۱ | `.exe` (NSIS) |
| مک (Intel و Apple Silicon) | `.dmg` یا `.pkg` یونیورسال |

> **هشدار اجرای اول.** نصب‌کننده‌ها هنوز امضای دیجیتال ندارند.
> در **ویندوز** ممکن است SmartScreen هشدار «Unknown publisher» بدهد: *More info ← Run anyway*.
> در **مک** بار اول روی برنامه راست‌کلیک کنید و *Open* را بزنید.

## داده چطور ذخیره می‌شود

**فضای کاری** یا **Vault** پوشه‌ای است که هنگام ساختن یا باز کردن فضای کاری در برنامهٔ دسکتاپ انتخاب می‌کنید. نویس صفحه‌ها و پیوست‌ها را در همان پوشه ذخیره می‌کند.

</div>

```
MyVault/
  .nevis/vault.json            نسخه‌ی قالب Vault
  pages/<id>.json              هر صفحه یا پوشه یک فایل (سند TipTap + متادیتا)
  files/ab/<sha256>            پیوست‌ها (نام‌گذاری بر پایه‌ی هش؛ هیچ‌وقت conflict ندارند)
  history/<pageId>/<ts>.json   نسخه‌های قبلی صفحه (تا ۴۰ تا)
  kv/<key>.json                تنظیمات هم‌گام (مثل زمان‌بندی فلش‌کارت‌ها)
```

<div dir="rtl">

نام فایل‌ها شناسه است نه عنوان، پس تغییر نام و جابه‌جایی conflict نمی‌سازد؛ هر نوشتن atomic است (فایل موقت ← `fsync` ← rename)؛ هر ویرایش دقیقاً یک فایل را تغییر می‌دهد. دلیل این تصمیم‌ها در [ADR-0003](docs/adr/0003-vault-and-sync.md) آمده است.

## ساخته‌شده با

| | |
|---|---|
| پوسته | [Tauri 2](https://tauri.app/) (Rust) |
| رابط | React 19، TypeScript، Vite |
| ادیتور | [TipTap 3](https://tiptap.dev/) (ProseMirror) |
| فرمول / نمودار | KaTeX، Mermaid |
| ذخیره‌سازی | فایل ساده در پوشه‌ی Vault؛ IndexedDB هنگام اجرا در مرورگر |

## ساخت از سورس

**پیش‌نیازها:** Node.js نسخه‌ی ۲۲٫۱۸ به بالا، Rust (stable) و [پیش‌نیازهای Tauri](https://tauri.app/start/prerequisites/) برای سیستم‌عامل شما (ویندوز: Visual Studio Build Tools با *Desktop development with C++*؛ مک: Xcode Command Line Tools).

</div>

```bash
git clone https://github.com/0xVexor/Nevis.git
cd Nevis/spike/tiptap
npm install
```

```bash
npm run tauri dev      # اپ دسکتاپ در حالت توسعه
npm run dev            # فقط رابط وب در مرورگر (http://localhost:5173)
npm run tauri build    # نصب‌کننده برای سیستم‌عامل فعلی (src-tauri/target/release/bundle/)
```

```bash
cd spike/tiptap/src-tauri && cargo test        # Rust
cd .. && npx tsc -b                            # بررسی نوع‌ها
```

<div dir="rtl">

## توسعه و انتشار

شاخهٔ `dev` برای توسعه است. تغییرات جدید ابتدا با Pull Request وارد `dev` می‌شوند و فقط نسخه‌های نهایی از `dev` به `main` مرج می‌شوند.

[روند کامل گیت](docs/git-flow.md) و [یادداشت انتشار نسخهٔ ۱](docs/releases/v1.0.0.md) را ببینید. نصب‌کننده‌های ویندوز و مک از تگ نسخهٔ نهایی روی `main` ساخته می‌شوند و انتشار پس از موفقیت هر دو بیلد انجام می‌شود.

## ساختار مخزن

| مسیر | محتوا |
|---|---|
| `spike/tiptap/` | خود برنامه: رابط React (`src/`) و پوسته‌ی Tauri (`src-tauri/`) |
| `spike/tiptap/src-tauri/src/` | Rust: `vault`، `database`، `index`، `portable` (پشتیبان‌گیری) و `registry` |
| `db/` | migrationهای SQLite، نرمال‌سازی فارسی و آزمون‌های Node |
| `docs/` | مستندات طراحی، [ADRها](docs/adr/) و سایت پروژه |

## به‌روزرسانی از داخل برنامه

نسخه‌های دسکتاپ که برای به‌روزرسانی امضاشده پیکربندی شده‌اند، ریلیز Latest را خودکار بررسی می‌کنند و داخل برنامه اعلان نشان می‌دهند. از **تنظیمات ← درباره ← به‌روزرسانی‌ها** می‌توانید دستی بررسی کنید یا **دریافت نسخه‌های پیش‌انتشار** را روشن کنید؛ این گزینه پیش‌فرض خاموش است. پس از دانلود، با انتخاب «نصب و راه‌اندازی دوباره»، تغییرات ذخیره و نسخهٔ جدید نصب می‌شود. کاربران نسخه‌های قدیمی باید یک‌بار نسخهٔ دارای این قابلیت را دستی نصب کنند. [راهنمای راه‌اندازی امضا و انتشار](docs/updates.md).

## نقشه‌ی راه

- نصب‌کننده‌های امضاشده (ویندوز و مک)
- اپ موبایل (iOS / Android) روی همان قالب Vault
- ایندکس SQLite محلی برای جست‌وجو و بک‌لینک در Vaultهای خیلی بزرگ

## حریم خصوصی

Nevis روی کامپیوتر شما اجرا می‌شود. تحلیل رفتار (analytics) و telemetry ندارد و یادداشت‌هایتان را جایی نمی‌فرستد، مگر اینکه همگام‌سازی را روشن کنید: آن‌وقت فایل‌هایتان به سرور همگام‌سازی‌ای که انتخاب کرده‌اید می‌رود. آن سرور ساختار را نمی‌فهمد ولی **رمزنگاری سرتاسری نیست**؛ هر کس سرور را اجرا کند می‌تواند فایل‌های شما را بدون رمز بخواند (از HTTPS و فقط سروری که به آن اعتماد دارید استفاده کنید؛ [راهنمای سرور](server/README.md)). جزئیات: [سیاست حریم خصوصی](https://0xvexor.github.io/Nevis/privacy.html).

---

<div align="center">
<sub>ساخته‌ی Vexor</sub>
</div>

</div>
