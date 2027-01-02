# What R8 leaves out of builds without --debug: unused code of the libraries. Names stay, so that crash reports can be read.
-dontobfuscate
-keepattributes *
-dontwarn **
-keep class app.shadowing.** { *; }
# These find their own classes by name.
-keep class com.yausername.** { *; }
-keep class com.fasterxml.jackson.** { *; }
-keep class com.google.crypto.tink.** { *; }
-keep class org.apache.commons.compress.archivers.zip.** { *; }
-keep class * extends androidx.room.RoomDatabase { *; }
