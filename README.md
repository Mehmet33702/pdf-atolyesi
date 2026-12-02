# PDF Atölyesi (v2.9.14)

Tarayıcıda ve masaüstünde çalışan, sunucu gerektirmeyen PDF ve görsel düzenleyici / dönüştürücü. Dosyalarınız cihazınızdan çıkmaz; tüm işlemler yerel olarak yapılır.

**Canlı sürüm:** https://mehmet33702.github.io/pdf-atolyesi/

## Özellikler

* **PDF ve Görsel Desteği:** PDF dosyalarının yanı sıra **PNG, JPG, WebP** görselleri açılabilir, sürükle-bırak yapılabilir veya ekran görüntüsü doğrudan **`Ctrl+V`** ile yapıştırılarak yeni belge ya da mevcut belgeye yeni sayfa olarak eklenebilir.
* **Görüntüleme ve Gezinme:** Sürekli kaydırma, yakınlaştırma/uzaklaştırma, ekrana sığdırma, sol küçük sayfa önizleme paneli, sayfa numarasına hızlı geçiş, mobil uyumlu arayüz ve manuel/otomatik açık-koyu tema.
* **Zengin Metin Ekleme (`Metin`):** Sayfada herhangi bir yere taşınabilir ve boyutlandırılabilir metin kutusu eklenir. Sağ biçimlendirme paneli ve metin üstü mini çubuk üzerinden yerel sistem yazı tipleri, boyut, renk, kelime bazlı kalın/italik, sola/ortaya/sağa/iki yana yaslama, ilk satır girintisi ve satır aralığı ayarlanabilir.
* **Çizim ve Not:** Vurgulama, serbest çizim, dikdörtgen ve renk seçilebilir kapama kutusu.
* **Sayfa Yönetimi:** Döndürme, silme, yukarı/aşağı taşıma.
* **Metin Düzenleme (`Metin Düzenle` / `OCR`):** Dijital PDF'lerde doğrudan vektörel metin katmanını, taranmış sayfalarda kontrast ön işlemeli Türkçe OCR (Tesseract.js) kullanarak paragraf bloklarını algılar. Kutuya tıklayarak veya bölge çizerek yazı tipi, boyut, renk, hizalama, girinti, satır aralığı ve **filigranı koruyarak** arka plan temizleme seçenekleriyle çoklu blok halinde düzenleme yapılabilir.
* **Word (`.docx`) ve Excel (`.xlsx`) Dönüştürme:** Harici sunucu veya dönüştürme kütüphanesi gerektirmeden doğrudan OOXML üretir. Dijital metin + OCR hibrit okuma, çizgili ve çizgisiz (hizalı) tablo algılama, görseller için perspektif/eğim düzeltme, koyu ekran görüntüsü çerçevesi temizleme, çift geçişli hücre OCR ve Excel'de sayı/para birimi/yüzde/tarih biçimlendirme destekler.
* **Yazdırma, Kaydetme ve Güvenlik:** `Ctrl+Z` ile geri alma, `Ctrl+P` ile doğrudan yazdırma, kaydedilmemiş değişiklik uyarısı; destekleyen tarayıcılarda dosyanın üzerine kaydetme (`Kaydet`) veya konum seçerek kaydetme (`Farklı Kaydet`).

## Kurulum ve Çalıştırma

### 1. Web (Statik Sunucu / GitHub Pages)

Derleme gerektirmez. Dosyaları doğrudan herhangi bir statik sunucuda yayınlayabilirsiniz:

```text
index.html
style.css
app.js
ocr.js
export.js
image-ocr-pro.js
fonts/          # (İsteğe bağlı: PDF'e gömülecek .ttf / .otf fontlar)
manifest.json   # (PWA için isteğe bağlı)
icon.svg        # (PWA için isteğe bağlı)
sw.js           # (PWA ve sürüm senkronizasyonu için isteğe bağlı)