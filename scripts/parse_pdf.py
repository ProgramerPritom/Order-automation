from pypdf import PdfReader

reader = PdfReader('Regenerate picture/product_description_updated.pdf')
full_text = []
for i, page in enumerate(reader.pages):
    full_text.append(f"--- PAGE {i+1} ---")
    full_text.append(page.extract_text() or "")

with open('scripts/pypdf_dump.txt', 'w', encoding='utf-8') as f:
    f.write('\n'.join(full_text))

print(f"Extracted {len(reader.pages)} pages to scripts/pypdf_dump.txt")

