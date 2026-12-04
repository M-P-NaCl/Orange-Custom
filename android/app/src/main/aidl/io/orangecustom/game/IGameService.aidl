package io.orangecustom.game;
interface IGameService {
    String getState();
    String getError();
    void stopGame();
    void saveGame();
    void restoreGame(String stage);
}
