package cur.kintsugi.hud.mixin;

import cur.kintsugi.hud.MenuArt;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.RotatingCubeMapRenderer;
import net.minecraft.client.gui.screen.TitleScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Cambia el panorama giratorio del menú principal por la imagen del pack (solo en esa pantalla). */
@Mixin(RotatingCubeMapRenderer.class)
public class RotatingCubeMapMixin {
    @Inject(method = "render(Lnet/minecraft/client/gui/DrawContext;IIFF)V", at = @At("HEAD"), cancellable = true)
    private void kintsugi$background(DrawContext context, int width, int height, float alpha, float delta, CallbackInfo ci) {
        if (MinecraftClient.getInstance().currentScreen instanceof TitleScreen) {
            MenuArt.drawBackground(context, width, height);
            ci.cancel();
        }
    }
}
