#include <jni.h>
#include <android/log.h>
#include <unistd.h>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <thread>
#include <vector>
#include <algorithm>
namespace node { int Start(int argc, char* argv[]); }
static std::string value(JNIEnv* env, jstring text) {
    const char* utf = env->GetStringUTFChars(text, nullptr);
    std::string result(utf); env->ReleaseStringUTFChars(text, utf); return result;
}
extern "C" JNIEXPORT jint JNICALL Java_io_orangecustom_game_GameService_startNode(JNIEnv* env, jclass, jstring rootArg, jstring dataArg, jstring cacheArg) {
    const auto root = value(env, rootArg), data = value(env, dataArg), cache = value(env, cacheArg);
    setenv("TMPDIR", cache.c_str(), 1);
    setenv("FORGE_DATA_DIR", data.c_str(), 1);
    setenv("FORGE_CLIENT_DIR", (root + "/dist/client").c_str(), 1);
    setenv("NODE_OPTIONS", "--max-old-space-size=256", 1);
    if (chdir(root.c_str()) != 0) return 2;
    int descriptors[2];
    if (pipe(descriptors) == 0) {
        dup2(descriptors[1], STDOUT_FILENO); dup2(descriptors[1], STDERR_FILENO); close(descriptors[1]);
        setvbuf(stdout, nullptr, _IONBF, 0); setvbuf(stderr, nullptr, _IONBF, 0);
        std::thread([fd = descriptors[0]]() { FILE* stream = fdopen(fd, "r"); char line[2048]; while (fgets(line, sizeof(line), stream)) __android_log_write(ANDROID_LOG_INFO, "OrangeNode", line); fclose(stream); }).detach();
    }
    std::vector<std::string> strings = {"node", root + "/dist/android.mjs", root, data};
    size_t size = 0; for (const auto& text : strings) size += text.size() + 1;
    std::vector<char> storage(size); std::vector<char*> args; size_t offset = 0;
    for (const auto& text : strings) { args.push_back(storage.data() + offset); std::copy(text.begin(), text.end(), storage.begin() + offset); offset += text.size() + 1; }
    return node::Start(static_cast<int>(args.size()), args.data());
}
