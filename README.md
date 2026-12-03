# PDF Atölyesi (v2.9.14)

Tarayıcıda ve masaüstünde çalışan, sunucu gerektirmeyen PDF ve görsel düzenleyici / dönüştürücü. Dosyalarınız cihazınızdan çıkmaz; tüm işlemler yerel olarak yapılır.

**Canlı sürüm:** https://mehmet33702.github.io/pdf-atolyesi/

## Özellikler

- **PDF ve Görsel Desteği (Deneysel):** PDF dosyalarının yanı sıra deneysel olarak **PNG, JPG, WebP** görselleri açılabilir, sürükle-bırak yapılabilir veya ekran görüntüsü doğrudan **`Ctrl+V`** ile yapıştırılarak yeni belge ya da mevcut belgeye yeni sayfa olarak eklenebilir.
- **Görüntüleme ve Gezinme:** Sürekli kaydırma, yakınlaştırma/uzaklaştırma, ekrana sığdırma, sol küçük sayfa önizleme paneli, sayfa numarasına hızlı geçiş, mobil uyumlu arayüz ve manuel/otomatik açık-koyu tema.
- **Zengin Metin Ekleme (`Metin`):** Sayfada herhangi bir yere taşınabilir ve boyutlandırılabilir metin kutusu eklenir. Sağ biçimlendirme paneli ve metin üstü mini çubuk üzerinden yerel sistem yazı tipleri, boyut, renk, kelime bazlı kalın/italik, sola/ortaya/sağa/iki yana yaslama, ilk satır girintisi ve satır aralığı ayarlanabilir.
- **Çizim ve Not:** Vurgulama, serbest çizim, dikdörtgen ve renk seçilebilir kapama kutusu.
- **Sayfa Yönetimi:** Döndürme, silme, yukarı/aşağı taşıma.
- **Metin Düzenleme (`Metin Düzenle` / `OCR`):** Dijital PDF'lerde doğrudan vektörel metin katmanını, taranmış sayfalarda kontrast ön işlemeli Türkçe OCR (Tesseract.js) kullanarak paragraf bloklarını algılar. Kutuya tıklayarak veya bölge çizerek yazı tipi, boyut, renk, hizalama, girinti, satır aralığı ve **filigranı koruyarak** arka plan temizleme seçenekleriyle çoklu blok halinde düzenleme yapılabilir.
- **Word (`.docx`) ve Excel (`.xlsx`) Dönüştürme:** Harici sunucu veya dönüştürme kütüphanesi gerektirmeden doğrudan OOXML üretir. Dijital metin + OCR hibrit okuma, çizgili ve çizgisiz (hizalı) tablo algılama, görseller için perspektif/eğim düzeltme, koyu ekran görüntüsü çerçevesi temizleme, çift geçişli hücre OCR ve Excel'de sayı/para birimi/yüzde/tarih biçimlendirme destekler.
- **Yazdırma, Kaydetme ve Güvenlik:** `Ctrl+Z` ile geri alma, `Ctrl+P` ile doğrudan yazdırma, kaydedilmemiş değişiklik uyarısı; destekleyen tarayıcılarda dosyanın üzerine kaydetme (`Kaydet`) veya konum seçerek kaydetme (`Farklı Kaydet`).

## Kurulum ve Çalıştırma

### 1. Web (Statik Sunucu / GitHub Pages)

Derleme gerektirmez. Dosyaları doğrudan herhangi bir statik sunucuda yayınlayabilirsiniz:

```text
index.html
style.css
app.js
ocr.js
export.js
image-ocr.js
fonts/          # (İsteğe bağlı: PDF'e gömülecek .ttf / .otf fontlar)
manifest.json   # (PWA için isteğe bağlı)
icon.svg        # (PWA için isteğe bağlı)
sw.js           # (PWA, çevrimdışı önbellek ve sürüm senkronizasyonu için isteğe bağlı)
```

Yerelde test etmek için proje klasöründe basit bir sunucu başlatmanız yeterlidir:

```bash
python -m http.server 8000
```

### 2. Masaüstü (Electron – İnternetsiz / Portable)

Tüm kütüphaneler ve Türkçe OCR modeli paket içine dahil edilerek tamamen çevrimdışı çalışabilir:

```bash
npm install
npm start       # Geliştirme modunda çalıştır
npm run dist    # Windows x64 kurulumsuz (portable) .exe üret
```

## Özel Font Gömme (`fonts/` Klasörü)

Uygulama lisans sorunlarını önlemek için kendi içinde font dağıtmaz. Türkçe karakterli (`ğ, ş, ı, İ...`) metinlerin PDF'e **seçilebilir vektör metin** olarak gömülmesi için kullanmak istediğiniz `.ttf` veya `.otf` dosyalarını uygulamanın yanındaki `fonts/` klasörüne koyabilirsiniz (isteğe bağlı olarak `fonts/fonts.json` ile eşleştirilebilir). Uygun font bulunamazsa PDF standart fontları (Helvetica, Times, Courier) veya Türkçe karakterler için yüksek çözünürlüklü PNG yedeği kullanılır.

## Kısayollar

| Kısayol                    | İşlev                                            |
| :------------------------- | :----------------------------------------------- |
| `Ctrl+O` / `Cmd+O`         | PDF veya görsel aç                               |
| `Ctrl+S` / `Cmd+S`         | Kaydet                                           |
| `Ctrl+V` / `Cmd+V`         | Panodaki görseli veya ekran görüntüsünü yapıştır |
| `Ctrl+Z` / `Cmd+Z`         | Geri al                                          |
| `Ctrl+P` / `Cmd+P`         | Yazdır                                           |
| `Ctrl+Enter` / `Cmd+Enter` | Metin düzenlemeyi uygula                         |
| `Esc`                      | Aktif metin kutusunu kapat                       |

## Gizlilik ve Sınırlamalar

- PDF ve görsel dosyaları hiçbir sunucuya yüklenmez. Web sürümünde yalnızca kütüphaneler (cdnjs, jsDelivr), arayüz yazı tipi (Google Fonts) ve OCR dil modeli (`tessdata.projectnaptha.com`) CDN'den indirilir; PWA önbelleği veya Electron masaüstü sürümüyle tamamen çevrimdışı kullanılabilir.
- Metin değiştirme ve beyaz kutu **gerçek redaksiyon değildir**; orijinal metin katmanı gizlense de dosya akışında kalabilir. Hassas/gizli verileri kalıcı olarak yok etmek için kullanmayın.
- Parola korumalı veya bozuk PDF'ler açılamaz.

## Kullanılan Kütüphaneler ve Lisans

- [PDF.js 3.11.174](https://mozilla.github.io/pdf.js/) (Apache-2.0)
- [pdf-lib 1.17.1](https://pdf-lib.js.org/) (MIT)
- [@pdf-lib/fontkit 1.1.1](https://github.com/Hopding/fontkit) (MIT)
- [Tesseract.js 5.x](https://tesseract.projectnaptha.com/) ve `tessdata` Türkçe modeli (Apache-2.0)
- [IBM Plex Sans](https://fonts.google.com/specimen/IBM+Plex+Sans) (SIL OFL 1.1)
