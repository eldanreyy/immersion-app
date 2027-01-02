package app.shadowing;

import java.util.Arrays;
import java.util.List;

/** Checks where long sound is cut. build.py runs it with each build. */
final class SubtitlerTest {
    private static void same(List<Double> got, Double... want) {
        if (!got.equals(Arrays.asList(want))) throw new AssertionError(got + " instead of " + Arrays.asList(want));
    }

    public static void main(String[] args) {
        List<Double> none = Arrays.asList();
        same(Subtitler.cuts(300, none), 0.0, 300.0);
        same(Subtitler.cuts(900, none), 0.0, 900.0); // no short rest
        same(Subtitler.cuts(1800, none), 0.0, 600.0, 1200.0, 1800.0);
        // The nearest silence, up to two minutes away, and the next part counts from there.
        same(Subtitler.cuts(1800, Arrays.asList(100.0, 570.0, 650.0, 1300.0)), 0.0, 570.0, 1170.0, 1800.0);
        same(Subtitler.cuts(1800, Arrays.asList(479.0, 1100.0)), 0.0, 600.0, 1100.0, 1800.0);
        System.out.println("ok");
    }
}
