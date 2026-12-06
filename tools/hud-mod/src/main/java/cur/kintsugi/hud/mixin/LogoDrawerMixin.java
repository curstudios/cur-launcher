package cur.kintsugi.hud.mixin;

import cur.kintsugi.hud.MenuArt;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.LogoDrawer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** Pone el logo del pack en lugar del logo de Minecraft (y quita «Java Edition»). */
@Mixin(LogoDrawer.class)
public class LogoDrawerMixin {
    @Inject(method = "draw(Lnet/minecraft/client/gui/DrawContext;IFI)V", at = @At("HEAD"), cancellable = true)
    private void kintsugi$logo(DrawContext context, int screenWidth, float alpha, int y, CallbackInfo ci) {
        MenuArt.drawLogo(context, screenWidth, alpha, y);
        ci.cancel();
    }
}
