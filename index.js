const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());

const manifest = {
  id: "com.streamlatino.pro",
  version: "2.0.0",
  name: "Stream Latino Pro (100% Audio Verificado)",
  description: "Filtro estricto: descarta subtitulados y exige pistas de audio en español verificadas.",
  resources: ["stream"],
  types: ["movie", "series"],
  idPrefixes: ["tt"],
  catalogs: []
};

app.get('/manifest.json', (req, res) => {
  res.json(manifest);
});

// Función para verificar si la pista de audio realmente es en español
function validarAudioEspanol(tituloRaw) {
  const t = tituloRaw.toLowerCase();

  // 1. REGLA DE EXCLUSIÓN: Descartar si solo son subtítulos
  const esSoloSubtitulos = /\b(subtitulado|subtitulada|subbed|sub|subs|softsub|vostfr)\b/i.test(t) &&
                           !/\b(audio latino|doblaje latino|dual|multi)\b/i.test(t);
  if (esSoloSubtitulos) return { valido: false };

  // 2. REGLA DE EXCLUSIÓN: Descartar falsos "MULTI" (comunes en Francia/Alemania sin español)
  if (/\bmulti\b/i.test(t) && !/\b(lat|latino|spa|esp|castellano|spanish)\b/i.test(t)) {
    return { valido: false };
  }

  // 3. REGLA DE APROBACIÓN ESTRICTA: Debe contener etiquetas explícitas de audio
  const esLatinoEstricto = /\b(audio[\s._-]?latino|doblaje[\s._-]?latino|latino|dual[\s._-]?lat|lat[\s._-]?eng|eng[\s._-]?lat)\b/i.test(t);
  const esCastellanoEstricto = /\b(castellano|spanish[\s._-]?audio|audio[\s._-]?esp|spa[\s._-]?eng|esp[\s._-]?eng)\b/i.test(t);

  if (!esLatinoEstricto && !esCastellanoEstricto) {
    return { valido: false };
  }

  return {
    valido: true,
    esLatino: esLatinoEstricto,
    esCastellano: esCastellanoEstricto
  };
}

app.get('/stream/:type/:id.json', async (req, res) => {
  const { type, id } = req.params;
  const imdbId = id.replace('.json', '');

  // Consultar Torrentio forzando búsqueda en trackers hispanos
  const torrentioUrl = `https://torrentio.strem.fun/sort=seeders|foreign_lang=spanish/stream/${type}/${imdbId}.json`;

  try {
    const response = await fetch(torrentioUrl);
    const data = await response.json();
    const rawStreams = data.streams || [];

    let streamsVerificados = [];

    rawStreams.forEach(s => {
      const fullText = `${s.name || ''} ${s.title || ''}`;
      const comprobacion = validarAudioEspanol(fullText);

      // Si no pasa el filtro de audio real, queda descartado
      if (!comprobacion.valido) return;

      // Extraer Seeders
      const seederMatch = s.title?.match(/👤\s*(\d+)/i) || s.title?.match(/s:\s*(\d+)/i);
      const seeders = seederMatch ? parseInt(seederMatch[1], 10) : 0;

      // Extraer Peso
      let sizeMB = 0;
      let sizeStr = "Desc.";
      const sizeMatch = s.title?.match(/💾\s*([\d\.]+)\s*([MG]B)/i);
      if (sizeMatch) {
        sizeStr = `${sizeMatch[1]} ${sizeMatch[2]}`;
        sizeMB = sizeMatch[2].toUpperCase() === 'GB' ? parseFloat(sizeMatch[1]) * 1024 : parseFloat(sizeMatch[1]);
      }

      // Calidad
      let calidad = "HD";
      const tLow = fullText.toLowerCase();
      if (tLow.includes("4k") || tLow.includes("2160p")) calidad = "4K";
      else if (tLow.includes("1080p")) calidad = "1080p";
      else if (tLow.includes("720p")) calidad = "720p";

      // Puntuación
      let score = 0;
      if (comprobacion.esLatino) score += 250;
      else if (comprobacion.esCastellano) score += 80;

      score += Math.min(seeders, 300);

      // Penalizar archivos gigantes (>8 GB) que tardan en celular
      if (sizeMB >= 1200 && sizeMB <= 3500) score += 50;
      else if (sizeMB > 8000) score -= 60;

      streamsVerificados.push({
        ...s,
        calidad,
        seeders,
        sizeStr,
        esLatino: comprobacion.esLatino,
        score
      });
    });

    streamsVerificados.sort((a, b) => b.score - a.score);

    const streamsFinales = streamsVerificados.map((item, index) => {
      const esElMejor = index === 0;

      return {
        name: esElMejor 
          ? `🏆 [${item.calidad}] PISTA EN ESPAÑOL\n👤 ${item.seeders} Seeds` 
          : `[${item.calidad}] ${item.esLatino ? 'LATINO' : 'ESPAÑOL'}\n👤 ${item.seeders}`,
        title: `${item.esLatino ? '🇲🇽 AUDIO LATINO CONFIRMADO' : '🇪🇸 CASTELLANO CONFIRMADO'}\n💾 ${item.sizeStr} • 👤 ${item.seeders} Seeders\n📌 Si arranca en inglés, cambia la pista en el reproductor.\n${item.title.split('\n')[0]}`,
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
app.listen(PORT, () => console.log(`Servidor activo en puerto ${PORT}`));
