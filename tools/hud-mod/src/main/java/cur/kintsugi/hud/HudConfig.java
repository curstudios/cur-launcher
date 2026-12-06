package cur.kintsugi.hud;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;

/** Ajustes del panel. Se editan en config/kintsugiland_hud.json del server y se envían a los jugadores. */
public record HudConfig(String title, List<String> messages, int firstDelaySeconds, int everySeconds,
                        int visibleSeconds, int noticeSeconds, int slideInMs, int slideOutMs) {

    public static final int MAX_MESSAGES = 40;
    public static final int MAX_LENGTH = 120;

    public static final HudConfig DEFAULT = new HudConfig("KINTSUGILAND REBIRTH", List.of(
        "Hoy sí construyo algo bonito. Mentira.",
        "Mide dos veces, rompe una.",
        "Ese creeper también tenía planes.",
        "El cofre siempre está lleno, menos el tuyo.",
        "Un diamante más y descanso. Seguro.",
        "No es lag, es suspenso.",
        "Cuidado, la lava no perdona.",
        "Tu casa no está desordenada, tiene personalidad.",
        "Pica hacia abajo, pero con estilo.",
        "Si algo explota, fue una función.",
        "Respira, el inventario es de todos.",
        "Aquí nadie te juzga. Solo el aldeano."
    ), 20, 300, 8, 14, 450, 380);

    /** Corrige valores fuera de rango o vacíos para que un error en el archivo no rompa el panel. */
    public HudConfig sanitize() {
        String t = title == null ? "" : title.trim();
        if (t.isEmpty()) t = DEFAULT.title;
        if (t.length() > 40) t = t.substring(0, 40);
        List<String> ms = new ArrayList<>();
        if (messages != null) {
            for (String m : messages) {
                if (m == null) continue;
                m = m.trim();
                if (m.isEmpty()) continue;
                ms.add(m.length() > MAX_LENGTH ? m.substring(0, MAX_LENGTH) : m);
                if (ms.size() >= MAX_MESSAGES) break;
            }
        }
        if (ms.isEmpty()) ms = DEFAULT.messages;
        return new HudConfig(t, List.copyOf(ms),
            clamp(firstDelaySeconds, 0, 3600), clamp(everySeconds, 10, 86400),
            clamp(visibleSeconds, 2, 60), clamp(noticeSeconds, 2, 120),
            clamp(slideInMs, 100, 3000), clamp(slideOutMs, 100, 3000));
    }

    private static int clamp(int v, int lo, int hi) { return Math.max(lo, Math.min(hi, v)); }

    public static HudConfig fromJson(JsonObject o) {
        HudConfig d = DEFAULT;
        List<String> ms = new ArrayList<>();
        if (o.has("messages") && o.get("messages").isJsonArray()) {
            for (JsonElement e : o.getAsJsonArray("messages")) if (e.isJsonPrimitive()) ms.add(e.getAsString());
        } else ms = d.messages;
        return new HudConfig(
            o.has("title") ? o.get("title").getAsString() : d.title, ms,
            intOr(o, "firstDelaySeconds", d.firstDelaySeconds), intOr(o, "everySeconds", d.everySeconds),
            intOr(o, "visibleSeconds", d.visibleSeconds), intOr(o, "noticeSeconds", d.noticeSeconds),
            intOr(o, "slideInMs", d.slideInMs), intOr(o, "slideOutMs", d.slideOutMs)).sanitize();
    }

    private static int intOr(JsonObject o, String key, int fallback) {
        try { return o.has(key) ? o.get(key).getAsInt() : fallback; } catch (Exception e) { return fallback; }
    }

    public void writeTo(JsonObject o) {
        o.addProperty("title", title);
        JsonArray arr = new JsonArray();
        for (String m : messages) arr.add(m);
        o.add("messages", arr);
        o.addProperty("firstDelaySeconds", firstDelaySeconds);
        o.addProperty("everySeconds", everySeconds);
        o.addProperty("visibleSeconds", visibleSeconds);
        o.addProperty("noticeSeconds", noticeSeconds);
        o.addProperty("slideInMs", slideInMs);
        o.addProperty("slideOutMs", slideOutMs);
    }
}
