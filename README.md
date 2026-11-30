# PDF Atölyesi

Tarayıcıda çalışan, sunucu gerektirmeyen PDF ve görsel düzenleyici / dönüştürücü. Dosyalarınız cihazınızdan çıkmaz; tüm işlemler yerel olarak tarayıcıda yapılır.

**Canlı sürüm:** https://mehmet33702.github.io/pdf-atolyesi/

## Özellikler

* **PDF ve Görsel Desteği:** PDF dosyalarının yanı sıra **PNG, JPG, WebP** görselleri açılabilir, sürükle-bırak yapılabilir veya ekran görüntüsü doğrudan **`Ctrl+V`** ile yapıştırılarak yeni belge ya da mevcut belgeye yeni sayfa olarak eklenebilir.
* **Görüntüleme:** Sürekli kaydırma, yakınlaştırma/uzaklaştırma, ekrana sığdırma, mobil uyumlu arayüz ve otomatik açık/koyu tema.
* **Zengin Metin Ekleme (`Metin`):** Sayfada herhangi bir yere taşınabilir ve boyutlandırılabilir metin kutusu eklenir. Sağ biçimlendirme paneli ve metin üstü mini çubuk üzerinden yerel sistem yazı tipleri, boyut, renk, kelime bazlı kalın/italik, sola/ortaya/sağa/iki yana yaslama, ilk satır girintisi ve satır aralığı ayarlanabilir.
* **Çizim ve Not:** Vurgulama, serbest çizim, dikdörtgen ve renk seçilebilir kapama kutusu.
* **Sayfa Yönetimi:** Döndürme, silme, yukarı/aşağı taşıma.
* **Metin Düzenleme (`Düzenle`):** Dijital PDF'lerde doğrudan vektörel metin katmanını, taranmış sayfalarda kontrast ön işlemeli Türkçe OCR (Tesseract.js) kullanarak paragraf bloklarını algılar. Kutuya tıklayarak veya bölge çizerek yazı tipi, boyut, renk, hizalama, girinti, satır aralığı ve **filigranı koruyarak** arka plan temizleme seçenekleriyle çoklu blok halinde düzenleme yapılabilir.
* **Word (`.docx`) ve Excel (`.xlsx`) Dönüştürme:** Harici sunucu veya dönüştürme kütüphanesi gerektirmeden tarayıcıda doğrudan OOXML üretir. Dijital metin + OCR hibrit okuma, çizgili ve çizgisiz (hizalı) tablo algılama, görseller için koyu ekran görüntüsü çerçevesi temizleme ve hücre bazlı OCR, Excel'de sayı/para birimi/yüzde/tarih biçimlendirme destekler.
* **Yazdırma, Kaydetme ve Geri Alma:** `Ctrl+Z` ile geri alma, `Ctrl+P` ile doğrudan yazdırma; destekleyen tarayıcılarda dosyanın üzerine kaydetme (`Kaydet`) veya konum seçerek kaydetme (`Farklı Kaydet`).

## Kurulum ve Yayınlama

Derleme gerektirmez. Dosyaları doğrudan GitHub Pages veya herhangi bir statik sunucu üzerinde yayınlayabilirsiniz:

```text
index.html
style.css
app.js
ocr.js
export.js
image-export.js
manifest.json   # (PWA için isteğe bağlı)
icon.svg        # (PWA için isteğe bağlı)
sw.js           # (PWA için isteğe bağlı)
```

Yerelde test etmek için proje klasöründe basit bir sunucu başlatmanız yeterlidir:

```bash
python -m http.server 8000
```

## Kısayollar

| Kısayol | İşlev |
| :--- | :--- |
| `Ctrl+V` / `Cmd+V` | Panodaki görseli veya ekran görüntüsünü yapıştır |
| `Ctrl+Z` / `Cmd+Z` | Geri al |
| `Ctrl+P` / `Cmd+P` | Yazdır |
| `Ctrl+Enter` / `Cmd+Enter` | Metin düzenlemeyi uygula |
| `Esc` | Aktif metin kutusunu kapat |

## Gizlilik ve Sınırlamalar

* PDF ve görsel dosyaları hiçbir sunucuya yüklenmez. Yalnızca kütüphaneler (cdnjs, jsDelivr), yazı tipleri (Google Fonts, DejaVu TTF) ve OCR dil modeli (`tessdata.projectnaptha.com`) tarayıcı tarafından CDN'den indirilir.
* Eklenen ve düzenlenen metinler Unicode destekli (DejaVu) **seçilebilir vektör metin** olarak PDF'e gömülür (font indirilemezse PNG yedeğine düşer). Çizimler raster katman, kapama kutuları vektör olarak işlenir.
* Metin değiştirme ve beyaz kutu **gerçek redaksiyon değildir**; orijinal metin katmanı gizlense de dosya akışında kalabilir. Hassas/gizli verileri kalıcı olarak yok etmek için kullanmayın.
* Parola korumalı veya bozuk PDF'ler açılamaz.

## Kullanılan Kütüphaneler ve Lisans

* [PDF.js 3.11.174](https://mozilla.github.io/pdf.js/) (Apache-2.0)
* [pdf-lib 1.17.1](https://pdf-lib.js.org/) (MIT)
* [@pdf-lib/fontkit 1.1.1](https://github.com/Hopding/fontkit) (MIT)
* [Tesseract.js 5.x](https://tesseract.projectnaptha.com/) ve `tessdata` Türkçe modeli (Apache-2.0)
* [IBM Plex Sans](https://fonts.google.com/specimen/IBM+Plex+Sans) (SIL OFL 1.1)
* [DejaVu Fonts](https://dejavu-fonts.github.io/) (Bitstream Vera / DejaVu Lisansı)

Bu proje [MIT Lisansı](LICENSE) ile lisanslanmıştır.