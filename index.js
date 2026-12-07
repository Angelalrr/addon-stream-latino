const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

// MANIFIESTO DE TU ADDON (Lo que lee Stremio)
const manifest = {
  id: "com.streamlatino.pro",
  version: "1.0.0",
  name: "Stream Latino Pro",
  description: "Solo Audio Latino / Español ordenado por máximos seeders.",
  resources: ["stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt"],
  catalogs: []
};

app.get('/manifest.json', (req, res) => {
  res.json(manifest);
});

// MANEJADOR DE ENLACES (STREAM HANDLER)
app.get('/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const imdbId = id.replace('.json', '');

  // Consultar Torrentio configurado para priorizar español y seeders
  const torrentioUrl = `https://torrentio.strem.fun/sort=seeders|foreign_lang=spanish/stream/${type}/${imdbId}.json`;

  try {
    const response = await fetch(torrentioUrl);
    const data = await response.json();
    const rawStreams = data.streams || [];

    let streamsFiltrados = [];

    rawStreams.forEach(s => {
      const texto = `${s.name || ''} ${s.title || ''}`.toLowerCase();

      // Detección estricta de Español / Latino
      const esLatino = /\b(lat|latino|dual|multi|audio latino)\b/i.test(texto);
      const esCastellano = /\b(castellano|spanish|esp)\b/i.test(texto);

      // Si no tiene nada de español, se descarta por completo
      if (!esLatino && !esCastellano) return;

      // Extraer Seeders (👤)
      const seederMatch = s.title?.match(/👤\s*(\d+)/i) || s.title?.match(/s:\s*(\d+)/i);
      const seeders = seederMatch ? parseInt(seederMatch[1], 10) : 0;

      // Extraer Tamaño
      let sizeMB = 0;
      let sizeStr = "Desc.";
      const sizeMatch = s.title?.match(/💾\s*([\d\.]+)\s*([MG]B)/i);
      if (sizeMatch) {
        sizeStr = `${sizeMatch[1]} ${sizeMatch[2]}`;
        sizeMB = sizeMatch[2].toUpperCase() === 'GB' ? parseFloat(sizeMatch[1]) * 1024 : parseFloat(sizeMatch[1]);
      }

      // Calidad
      let calidad = "HD";
      if (texto.includes("4k") || texto.includes("2160p")) calidad = "4K";
      else if (texto.includes("1080p")) calidad = "1080p";
      else if (texto.includes("720p")) calidad = "720p";

      // PUNTUACIÓN INTELIGENTE
      let score = 0;
      if (esLatino) score += 200;
      else if (esCastellano) score += 80;

      score += Math.min(seeders, 300); // Priorizar velocidad

      // Premiar tamaño óptimo para streaming
      if (sizeMB >= 1000 && sizeMB <= 3500) score += 40;
      else if (sizeMB > 8000) score -= 50;

      streamsFiltrados.push({
        ...s,
        calidad,
        seeders,
        sizeStr,
        esLatino,
        score
      });
    });

    // Ordenar por el puntaje más alto
    streamsFiltrados.sort((a, b) => b.score - a.score);

    // Formatear resultados para Stremio
    const streamsFinales = streamsFiltrados.map((item, index) => {
      const esElMejor = index === 0;

      return {
        name: esElMejor 
          ? `🏆 MEJOR [${item.calidad}]\n👤 ${item.seeders}` 
          : `[${item.calidad}]\n👤 ${item.seeders}`,
        title: `${item.esLatino ? '🇲🇽 AUDIO LATINO / MULTI' : '🇪🇸 CASTELLANO'}\n💾 ${item.sizeStr} • 👤 ${item.seeders} Seeders\n${item.title.split('\n')[0]}`,
        infoHash: item.infoHash,
        fileIdx: item.fileIdx
      };
    });

    res.json({ streams: streamsFinales });

  } catch (error) {
    res.json({ streams: [] });
  }
});

const PORT = process.env.PORT || 7000;
app.listen(PORT, () => {
  console.log(`Addon corriendo en puerto ${PORT}`);
});
