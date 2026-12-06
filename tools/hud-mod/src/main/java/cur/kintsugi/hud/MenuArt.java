package cur.kintsugi.hud;

import com.mojang.blaze3d.systems.RenderSystem;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.util.Identifier;

/** Dibuja el fondo y el logo del menú principal (imágenes dentro del mod). */
public final class MenuArt {
    private static final Identifier BG = Identifier.of("kintsugiland_hud", "textures/gui/menu_bg.png");
    private static final Identifier LOGO = Identifier.of("kintsugiland_hud", "textures/gui/menu_logo.png");
    private static final int BG_W = 1600, BG_H = 900;
    private static final int LOGO_W = 1024, LOGO_H = 239;
    private static final int DARKEN = 0x40000000;

    private MenuArt() {}

    /** Imagen a pantalla completa, recortada para cubrir sin deformarse. */
    public static void drawBackground(DrawContext ctx, int width, int height) {
        double scale = Math.max((double) width / BG_W, (double) height / BG_H);
        int w = (int) Math.ceil(BG_W * scale), h = (int) Math.ceil(BG_H * scale);
        ctx.drawTexture(BG, (width - w) / 2, (height - h) / 2, w, h, 0f, 0f, BG_W, BG_H, BG_W, BG_H);
        ctx.fill(0, 0, width, height, DARKEN);
    }

    /** Logo del pack centrado, en el lugar del logo de Minecraft. */
    public static void drawLogo(DrawContext ctx, int screenWidth, float alpha, int y) {
        int w = Math.min(280, screenWidth - 40);
        int h = Math.round(w * (float) LOGO_H / LOGO_W);
        RenderSystem.enableBlend();
        RenderSystem.setShaderColor(1f, 1f, 1f, alpha);
        ctx.drawTexture(LOGO, (screenWidth - w) / 2, y, w, h, 0f, 0f, LOGO_W, LOGO_H, LOGO_W, LOGO_H);
        RenderSystem.setShaderColor(1f, 1f, 1f, 1f);
        RenderSystem.disableBlend();
    }
}
